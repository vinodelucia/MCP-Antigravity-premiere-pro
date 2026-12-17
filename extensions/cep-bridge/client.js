/* Premiere Pro Studio MCP - CEP Node.js / Chromium WebSocket Bridge Client */
(function () {
  'use strict';

  var nodeRequire = (typeof window !== 'undefined' && window.cep_node && typeof window.cep_node.require === 'function')
    ? window.cep_node.require
    : require;

  var fs = nodeRequire('fs');
  var path = nodeRequire('path');
  var os = nodeRequire('os');

  var ALL_CAPS = [
    'project.read',
    'project.write',
    'sequence.read',
    'sequence.edit',
    'sequence.razor',
    'sequence.snapshot',
    'effects.read',
    'effects.write',
    'keyframes.write',
    'transitions.write',
    'lumetri.write',
    'audio.write',
    'mogrt.write',
    'markers.write',
    'export.premiere',
    'export.ame',
    'playhead.control'
  ];

  var activeWs = null;
  var reconnectTimer = null;
  var logLines = [];
  var connectStarted = false;
  var lastLoggedStandby = false;

  window.PPRO_CLEAR_LOGS = function () {
    logLines = [];
    var box = document.getElementById('log-box');
    if (box) box.textContent = '';
  };

  window.PPRO_LIST_BACKUPS = function (cb) {
    evalHostScript('backups.list', {}, function (err, result) {
      if (err) { cb(err); return; }
      if (!result || !result.ok) {
        cb(new Error((result && result.error && result.error.message) || 'Falha ao listar backups.'));
        return;
      }
      cb(null, result.data);
    });
  };

  window.PPRO_RESTORE_BACKUP = function (backupName, mode, cb) {
    evalHostScript('backups.restore', { backupName: backupName, mode: mode || 'open' }, function (err, result) {
      if (err) { cb(err); return; }
      if (!result || !result.ok) {
        cb(new Error((result && result.error && result.error.message) || 'Falha ao restaurar backup.'));
        return;
      }
      cb(null, result.data);
    });
  };

  function detectClientRole() {
    try {
      if (window.__adobe_cep__ && typeof window.__adobe_cep__.getExtensionId === 'function') {
        var extId = String(window.__adobe_cep__.getExtensionId() || '');
        if (/\.headless$/i.test(extId)) return 'headless';
      }
    } catch (_) {}
    return 'panel';
  }

  var clientRole = detectClientRole();

  function getAppDataDir() {
    var localApp = (typeof process !== 'undefined' && process.env && process.env.LOCALAPPDATA)
      ? process.env.LOCALAPPDATA
      : path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localApp, 'PremiereProStudioMCP');
  }

  function getSessionFilePath() {
    return path.join(getAppDataDir(), 'bridge-session.json');
  }

  function appendDiskLog(line) {
    try {
      var dir = getAppDataDir();
      fs.mkdirSync(dir, { recursive: true });
      var logFile = path.join(dir, 'cep-bridge.log');
      try {
        var st = fs.statSync(logFile);
        if (st.size > 262144) {
          fs.writeFileSync(logFile, '', 'utf8');
        }
      } catch (_) {}
      fs.appendFileSync(logFile, line + '\n', 'utf8');
    } catch (_) {}
  }

  function log(msg) {
    var ts = new Date().toISOString();
    var uiLine = '[' + ts.slice(11, 19) + '] [' + clientRole + '] ' + msg;
    logLines.push(uiLine);
    if (logLines.length > 40) logLines.shift();
    var box = document.getElementById('log-box');
    if (box) {
      box.textContent = logLines.join('\n');
      box.scrollTop = box.scrollHeight;
    }
    appendDiskLog('[' + ts + '] [' + clientRole + '] ' + msg);
  }

  function setStatus(text, ok) {
    var badge = document.getElementById('status-badge');
    if (!badge) return;
    badge.textContent = text;
    badge.className = 'badge ' + (ok === true ? 'ok' : ok === false ? 'err' : '');
  }

  function readSession() {
    try {
      var raw = fs.readFileSync(getSessionFilePath(), 'utf8');
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed.port === 'number' && typeof parsed.token === 'string') {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function evalHostScript(method, params, cb) {
    var payload = JSON.stringify({ method: method, params: params || {} });
    var escaped = JSON.stringify(payload);
    var script = 'PPRO_STUDIO_DISPATCH(' + escaped + ')';
    if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function') {
      window.__adobe_cep__.evalScript(script, function (res) {
        try {
          cb(null, JSON.parse(res));
        } catch (e) {
          cb(new Error('Invalid ExtendScript response: ' + res));
        }
      });
    } else {
      cb(new Error('window.__adobe_cep__.evalScript is unavailable'));
    }
  }

  function scheduleReconnect(delayMs) {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, delayMs);
  }

  function connect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    var session = readSession();
    if (!session) {
      setStatus('Waiting for MCP Hub...', null);
      scheduleReconnect(2500);
      return;
    }

    var portEl = document.getElementById('hub-port');
    if (portEl) portEl.textContent = String(session.port);

    var ws;
    try {
      ws = new window.WebSocket('ws://127.0.0.1:' + session.port);
    } catch (err) {
      setStatus('WS Error', false);
      log('WebSocket init failed: ' + err.message);
      scheduleReconnect(3000);
      return;
    }

    activeWs = ws;
    var standbySuperseded = false;

    ws.onopen = function () {
      var hostVer = '27.0.0';
      try {
        if (window.__adobe_cep__ && typeof window.__adobe_cep__.getHostEnvironment === 'function') {
          var env = JSON.parse(window.__adobe_cep__.getHostEnvironment());
          if (env && env.appVersion) hostVer = String(env.appVersion);
        }
      } catch (_) {}

      ws.send(JSON.stringify({
        type: 'hello',
        backend: 'cep',
        clientRole: clientRole,
        extensionVersion: '1.0.0',
        premiereVersion: hostVer,
        token: session.token,
        capabilities: ALL_CAPS
      }));
      setStatus('Connected', true);
      if (!lastLoggedStandby || clientRole !== 'headless') {
        log('Connected to Hub on port ' + session.port);
      }

      // Query Premiere DOM info asynchronously for panel display
      evalHostScript('system.info', {}, function (err, info) {
        var pproVer = (!err && info && info.ok && info.data && info.data.premiereVersion) ? info.data.premiereVersion : hostVer;
        var qeAvail = (!err && info && info.ok && info.data && info.data.qeAvailable) ? 'Active' : 'Unavailable';
        var verEl = document.getElementById('ppro-version');
        var qeEl = document.getElementById('qe-status');
        if (verEl) verEl.textContent = String(pproVer);
        if (qeEl) qeEl.textContent = qeAvail;
      });
    };

    ws.onmessage = function (event) {
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      if (msg.type === 'hello_ack') {
        lastLoggedStandby = false;
        log('Handshake acknowledged (session ' + msg.sessionId + ')');
        return;
      }
      if (msg.type === 'standby') {
        standbySuperseded = true;
        setStatus('Standby (Panel Active)', null);
        if (!lastLoggedStandby) {
          log('Standing by: ' + (msg.reason || 'panel_active'));
          lastLoggedStandby = true;
        }
        return;
      }
      if (msg.type === 'progress') {
        if (typeof window.PPRO_UPDATE_PROGRESS === 'function') {
          window.PPRO_UPDATE_PROGRESS(msg);
        }
        return;
      }
      if (msg.jsonrpc === '2.0' && msg.id && msg.method) {
        log('RPC -> ' + msg.method);
        evalHostScript(msg.method, msg.params || {}, function (err, result) {
          if (activeWs !== ws || ws.readyState !== 1) return;
          if (err) {
            ws.send(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              ok: false,
              error: { code: 'EXECUTION_ERROR', message: err.message }
            }));
            return;
          }
          ws.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            ok: Boolean(result && result.ok),
            data: result ? result.data : undefined,
            error: result && !result.ok ? result.error : undefined
          }));
        });
      }
    };

    ws.onerror = function () {
      log('WebSocket error on port ' + session.port);
    };

    ws.onclose = function (ev) {
      if (activeWs === ws) activeWs = null;
      if (standbySuperseded || ev.code === 4002) {
        setStatus('Standby (Panel Active)', null);
        scheduleReconnect(60000);
        return;
      }
      lastLoggedStandby = false;
      setStatus('Disconnected', false);
      log('Closed (code ' + ev.code + '), reconnecting...');
      scheduleReconnect(2500);
    };
  }

  function startOnce() {
    if (connectStarted) return;
    connectStarted = true;
    var btn = document.getElementById('reconnect-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        if (activeWs) {
          try { activeWs.close(); } catch (_) {}
          activeWs = null;
        }
        connect();
      });
    }
    connect();
  }

  document.addEventListener('DOMContentLoaded', startOnce);
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    startOnce();
  }
})();

/* Premiere Pro Studio MCP - UXP Bridge (Manifest v5) */
(function () {
  'use strict';

  var ppro = null;
  var uxp = null;
  try {
    ppro = require('premierepro');
  } catch (e) {
    ppro = null;
  }
  try {
    uxp = require('uxp');
  } catch (e) {
    uxp = null;
  }

  var ws = null;
  var reconnectTimer = null;
  var logLines = [];
  var connectStarted = false;

  window.PPRO_CLEAR_LOGS = function () {
    logLines = [];
    var box = document.getElementById('log-box');
    if (box) box.textContent = '';
  };

  window.PPRO_LIST_BACKUPS = function (cb) {
    cb(new Error('Listagem direta de backups disponível no painel CEP.'));
  };

  function log(msg) {
    var ts = new Date().toISOString().slice(11, 19);
    logLines.push('[' + ts + '] ' + msg);
    if (logLines.length > 40) logLines.shift();
    var box = document.getElementById('log-box');
    if (box) {
      box.textContent = logLines.join('\n');
      box.scrollTop = box.scrollHeight;
    }
  }

  function setStatus(text, ok) {
    var badge = document.getElementById('status-badge');
    if (!badge) return;
    badge.textContent = text;
    badge.className = 'badge ' + (ok === true ? 'ok' : ok === false ? 'err' : '');
  }

  function getPremiereVersion() {
    try {
      if (uxp && uxp.host && uxp.host.version) return String(uxp.host.version);
      if (ppro && ppro.Application && typeof ppro.Application.getVersion === 'function') {
        return String(ppro.Application.getVersion());
      }
    } catch (_) {}
    return '27.0.0';
  }

  async function readBridgeSession() {
    if (!uxp || !uxp.storage || !uxp.storage.localFileSystem) {
      return null;
    }
    try {
      var lfs = uxp.storage.localFileSystem;
      var os = null;
      var pathMod = null;
      try { os = require('os'); } catch (_) {}
      try { pathMod = require('path'); } catch (_) {}
      var candidates = [];
      if (typeof process !== 'undefined' && process.env && process.env.LOCALAPPDATA) {
        candidates.push(process.env.LOCALAPPDATA + '\\PremiereProStudioMCP\\bridge-session.json');
      }
      if (os && typeof os.homedir === 'function') {
        candidates.push(os.homedir() + '\\AppData\\Local\\PremiereProStudioMCP\\bridge-session.json');
      }
      var tempFolder = null;
      try {
        tempFolder = await lfs.getTemporaryFolder();
        if (tempFolder && tempFolder.nativePath) {
          var appDataLocal = tempFolder.nativePath.replace(/\\Temp.*$/i, '');
          candidates.push(appDataLocal + '\\PremiereProStudioMCP\\bridge-session.json');
        }
      } catch (_) {}

      for (var i = 0; i < candidates.length; i++) {
        var winPath = candidates[i];
        var fileUrl = 'file:///' + winPath.replace(/\\/g, '/');
        try {
          var entry = await lfs.getEntryWithUrl(fileUrl);
          if (entry && entry.isFile) {
            var raw = await entry.read();
            var parsed = JSON.parse(raw);
            if (parsed && parsed.port && parsed.token) {
              return parsed;
            }
          }
        } catch (_) {}
      }
    } catch (err) {
      log('Session discovery err: ' + err.message);
    }
    return null;
  }

  function probeCapabilities() {
    var caps = [];
    if (!ppro) return caps;
    try {
      if (ppro.Project) {
        caps.push('project.read');
        caps.push('project.write');
      }
      if (ppro.Sequence) {
        caps.push('sequence.read');
        caps.push('sequence.snapshot');
        caps.push('playhead.control');
      }
      if (ppro.Marker || ppro.Markers) {
        caps.push('markers.write');
      }
      if (ppro.VideoFilterFactory || ppro.ComponentParam) {
        caps.push('effects.read');
        caps.push('effects.write');
        caps.push('keyframes.write');
      }
      if (ppro.TickTime) {
        caps.push('sequence.edit');
      }
    } catch (_) {}
    return caps;
  }

  async function getActiveProject() {
    if (!ppro || !ppro.Project) throw new Error('Premiere UXP Project API unavailable');
    var project = await ppro.Project.getActiveProject();
    if (!project) throw new Error('No active Premiere Pro project');
    return project;
  }

  async function runTransaction(project, name, fn) {
    if (typeof project.lockedAccess === 'function') {
      return await project.lockedAccess(async function () {
        if (typeof project.executeTransaction === 'function') {
          var out = null;
          await project.executeTransaction(function (compoundAction) {
            out = fn(compoundAction);
          }, name);
          return out;
        }
        return await fn(null);
      });
    }
    return await fn(null);
  }

  async function handleRpc(method, params) {
    if (method === 'system.ping') {
      return { pong: true, backend: 'uxp', premiereVersion: getPremiereVersion() };
    }
    if (method === 'system.info') {
      var proj = null;
      var seqName = null;
      try {
        proj = await getActiveProject();
        var seq = await proj.getActiveSequence();
        if (seq) seqName = seq.name;
      } catch (_) {}
      return {
        backend: 'uxp',
        premiereVersion: getPremiereVersion(),
        hasActiveProject: Boolean(proj),
        projectName: proj ? proj.name : null,
        activeSequenceName: seqName,
        capabilities: probeCapabilities()
      };
    }
    if (method === 'project.inspect') {
      var project = await getActiveProject();
      var root = await project.getRootItem();
      var seqs = typeof project.getSequences === 'function' ? await project.getSequences() : [];
      return {
        name: project.name,
        path: project.path,
        sequenceCount: seqs.length,
        sequences: seqs.map(function (s) { return { name: s.name, guid: s.guid }; }),
        rootName: root ? root.name : 'Root'
      };
    }
    if (method === 'sequence.inspect') {
      var project = await getActiveProject();
      var seq = await project.getActiveSequence();
      if (!seq) throw new Error('No active sequence');
      var frameSize = typeof seq.getFrameSize === 'function' ? await seq.getFrameSize() : { width: 1920, height: 1080 };
      var vCount = typeof seq.getVideoTrackCount === 'function' ? await seq.getVideoTrackCount() : 0;
      var aCount = typeof seq.getAudioTrackCount === 'function' ? await seq.getAudioTrackCount() : 0;
      var pos = typeof seq.getPlayerPosition === 'function' ? await seq.getPlayerPosition() : null;
      return {
        name: seq.name,
        guid: seq.guid,
        width: frameSize.width,
        height: frameSize.height,
        videoTrackCount: vCount,
        audioTrackCount: aCount,
        playheadSeconds: pos && pos.seconds !== undefined ? pos.seconds : 0
      };
    }
    if (method === 'sequence.setPlayhead') {
      var project = await getActiveProject();
      var seq = await project.getActiveSequence();
      if (!seq || !ppro.TickTime) throw new Error('CAPABILITY_UNAVAILABLE: setPlayhead');
      var tt = ppro.TickTime.createWithSeconds(Number(params.timeSec || 0));
      await seq.setPlayerPosition(tt);
      return { playheadSeconds: Number(params.timeSec || 0) };
    }
    if (method === 'sequence.createOrClone' && params.action === 'clone') {
      var project = await getActiveProject();
      var seq = await project.getActiveSequence();
      if (!seq || typeof seq.clone !== 'function') {
        var err = new Error('UXP sequence.clone not exposed in this build');
        err.code = 'CAPABILITY_UNAVAILABLE';
        throw err;
      }
      var cloned = await seq.clone();
      return { cloned: true, name: cloned ? cloned.name : params.newName || 'Cloned Sequence' };
    }

    // Any method not natively implemented in UXP yet signals CAPABILITY_UNAVAILABLE so BridgeHub routes cleanly to CEP
    var capErr = new Error('Method "' + method + '" handled by CEP fallback in this build.');
    capErr.code = 'CAPABILITY_UNAVAILABLE';
    throw capErr;
  }

  async function connect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    var session = await readBridgeSession();
    if (!session) {
      setStatus('Waiting for MCP Hub...', null);
      reconnectTimer = setTimeout(connect, 2500);
      return;
    }

    var portEl = document.getElementById('hub-port');
    if (portEl) portEl.textContent = String(session.port);

    var url = 'ws://127.0.0.1:' + session.port;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      setStatus('WS Error', false);
      log('Socket init failed: ' + err.message);
      reconnectTimer = setTimeout(connect, 3000);
      return;
    }

    ws.onopen = function () {
      var caps = probeCapabilities();
      var ver = getPremiereVersion();
      var verEl = document.getElementById('ppro-version');
      var capEl = document.getElementById('cap-count');
      if (verEl) verEl.textContent = ver;
      if (capEl) capEl.textContent = String(caps.length);

      ws.send(JSON.stringify({
        type: 'hello',
        backend: 'uxp',
        extensionVersion: '1.0.0',
        premiereVersion: ver,
        token: session.token,
        capabilities: caps
      }));
      setStatus('Connected', true);
      log('Connected to Hub on port ' + session.port + ' (' + caps.length + ' caps)');
    };

    ws.onmessage = async function (event) {
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      if (msg.type === 'hello_ack') {
        log('Handshake acknowledged (session ' + msg.sessionId + ')');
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
        try {
          var data = await handleRpc(msg.method, msg.params || {});
          ws.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            ok: true,
            data: data
          }));
        } catch (err) {
          ws.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            ok: false,
            error: {
              code: err.code || 'EXECUTION_ERROR',
              message: err.message || String(err)
            }
          }));
        }
      }
    };

    ws.onclose = function () {
      setStatus('Disconnected', false);
      ws = null;
      reconnectTimer = setTimeout(connect, 2500);
    };

    ws.onerror = function () {
      setStatus('Socket Error', false);
    };
  }

  function startOnce() {
    if (connectStarted) return;
    connectStarted = true;
    var btn = document.getElementById('reconnect-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        if (ws) {
          try { ws.close(); } catch (_) {}
          ws = null;
        }
        connect();
      });
    }
    connect();
  }

  document.addEventListener('DOMContentLoaded', startOnce);

  // Also start immediately if DOM already ready
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    startOnce();
  }
})();

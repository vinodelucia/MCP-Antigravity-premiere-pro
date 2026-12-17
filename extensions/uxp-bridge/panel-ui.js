/* Premiere Pro Studio MCP - Apple Glass Interactive Controller (UXP & CEP compatible) */
(function () {
  'use strict';

  var THEME_KEY = 'pproStudioTheme';
  var PIN_KEY = 'pproStudioPinned';

  var catalog = window.PPRO_COMMANDS_CATALOG || { categories: [], commands: [], workflows: [] };
  var activeCategory = 'all';
  var searchQuery = '';
  var activeTab = 'commands';
  var expandedMap = {};
  var toastTimer = null;
  var initialized = false;

  var TIER_META = {
    low: { label: 'Econômico · Hydrogen Low', cls: 'tier-low' },
    medium: { label: 'Moderado · Hydrogen Med/High', cls: 'tier-med' },
    scalable: { label: 'Escalonável · Pode pedir modelo maior', cls: 'tier-scale' }
  };

  function loadPinned() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(PIN_KEY) : null;
      var parsed = raw ? JSON.parse(raw) : [];
      return parsed instanceof Array ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function savePinned(list) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(PIN_KEY, JSON.stringify(list));
      }
    } catch (_) {}
  }

  var pinnedTools = loadPinned();

  function isPinned(toolName) {
    for (var i = 0; i < pinnedTools.length; i++) {
      if (pinnedTools[i] === toolName) return true;
    }
    return false;
  }

  function togglePin(toolName) {
    var next = [];
    var removed = false;
    for (var i = 0; i < pinnedTools.length; i++) {
      if (pinnedTools[i] === toolName) {
        removed = true;
      } else {
        next.push(pinnedTools[i]);
      }
    }
    if (!removed) next.unshift(toolName);
    pinnedTools = next;
    savePinned(pinnedTools);
    showToast(removed ? 'Removido dos fixados' : 'Fixado no topo');
    renderCommands();
  }

  function showToast(message) {
    var toast = document.getElementById('glass-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = 'glass-toast apple-glass-overlay visible';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.className = 'glass-toast apple-glass-overlay';
    }, 1700);
  }

  function copyText(text, btn, toastMsg) {
    function markCopied() {
      if (btn) {
        var orig = btn.getAttribute('data-orig') || btn.textContent;
        btn.setAttribute('data-orig', orig);
        btn.textContent = 'Copiado';
        btn.className = btn.className.indexOf('copied') === -1 ? btn.className + ' copied' : btn.className;
        setTimeout(function () {
          btn.textContent = orig;
          btn.className = btn.className.replace(/\s*copied/g, '');
        }, 1200);
      }
      showToast(toastMsg || 'Copiado — cole no Antigravity');
    }

    try {
      var uxpMod = typeof require === 'function' ? require('uxp') : null;
      if (uxpMod && uxpMod.clipboard && typeof uxpMod.clipboard.writeText === 'function') {
        uxpMod.clipboard.writeText(text).then(markCopied, function () {});
        return;
      }
    } catch (_) {}

    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(markCopied, function () {
        fallbackCopy(text, markCopied);
      });
      return;
    }
    fallbackCopy(text, markCopied);
  }

  function fallbackCopy(text, onDone) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onDone();
    } catch (_) {}
  }

  function applyTheme(theme) {
    var mode = theme === 'light' ? 'light' : 'dark';
    if (mode === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      if (window.localStorage) window.localStorage.setItem(THEME_KEY, mode);
    } catch (_) {}

    var icon = document.getElementById('theme-icon');
    if (icon) {
      if (mode === 'dark') {
        icon.innerHTML =
          '<circle cx="12" cy="12" r="4"></circle>' +
          '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>';
      } else {
        icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
      }
    }
  }

  function initTheme() {
    var saved = 'dark';
    try {
      if (window.localStorage) {
        saved = window.localStorage.getItem(THEME_KEY) || 'dark';
      }
    } catch (_) {}
    applyTheme(saved);

    var toggle = document.getElementById('theme-toggle-btn');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var isLight = document.documentElement.getAttribute('data-theme') === 'light';
        applyTheme(isLight ? 'dark' : 'light');
      });
    }
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createSvg(inner, w, h, cls) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    if (cls) svg.setAttribute('class', cls);
    svg.innerHTML = inner;
    return svg;
  }

  function renderPills() {
    var wrap = document.getElementById('cat-pills');
    if (!wrap) return;
    wrap.innerHTML = '';

    var allBtn = el('button', 'pill' + (activeCategory === 'all' ? ' active' : ''), 'Todos');
    allBtn.type = 'button';
    allBtn.addEventListener('click', function () {
      activeCategory = 'all';
      renderPills();
      renderCommands();
    });
    wrap.appendChild(allBtn);

    for (var i = 0; i < catalog.categories.length; i++) {
      (function (cat) {
        var btn = el('button', 'pill' + (activeCategory === cat.id ? ' active' : ''), cat.label);
        btn.type = 'button';
        btn.addEventListener('click', function () {
          activeCategory = cat.id;
          renderPills();
          renderCommands();
        });
        wrap.appendChild(btn);
      })(catalog.categories[i]);
    }
  }

  function buildCommandRow(cmd, keyPrefix) {
    var expandKey = keyPrefix + ':' + cmd.tool;
    var isExp = Boolean(expandedMap[expandKey]);
    var row = el('div', 'cmd-row' + (isExp ? ' expanded' : ''));

    var head = el('div', 'cmd-row-head');
    var left = el('div', 'cmd-row-left');
    left.appendChild(createSvg('<polyline points="9 18 15 12 9 6"></polyline>', 12, 12, 'chevron'));

    var tierInfo = TIER_META[cmd.tier] || TIER_META.low;
    var dot = el('span', 'tier-dot ' + tierInfo.cls);
    dot.setAttribute('title', tierInfo.label);
    left.appendChild(dot);

    left.appendChild(el('span', 'cmd-title', cmd.title));
    head.appendChild(left);

    var actions = el('div', 'cmd-row-actions');
    var pinned = isPinned(cmd.tool);
    var pinBtn = el('button', 'pin-btn' + (pinned ? ' pinned' : ''));
    pinBtn.type = 'button';
    pinBtn.title = pinned ? 'Desafixar' : 'Fixar no topo';
    pinBtn.appendChild(
      createSvg(
        pinned
          ? '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"></polygon>'
          : '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>',
        11,
        11
      )
    );
    pinBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      togglePin(cmd.tool);
    });
    actions.appendChild(pinBtn);

    var copyBtn = el('button', 'copy-mini', 'Copiar');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      copyText(cmd.example, copyBtn, 'Prompt copiado — cole no Antigravity');
    });
    actions.appendChild(copyBtn);
    head.appendChild(actions);

    head.addEventListener('click', function () {
      var next = !Boolean(expandedMap[expandKey]);
      expandedMap[expandKey] = next;
      row.className = 'cmd-row' + (next ? ' expanded' : '');
    });

    row.appendChild(head);

    var details = el('div', 'cmd-details');
    var metaLine = el('div', 'cmd-meta-line');
    var toolChip = el('button', 'cmd-tool-chip', cmd.tool);
    toolChip.type = 'button';
    toolChip.title = 'Copiar nome da tool';
    toolChip.addEventListener('click', function (ev) {
      ev.stopPropagation();
      copyText(cmd.tool, null, 'Tool "' + cmd.tool + '" copiada');
    });
    metaLine.appendChild(toolChip);
    metaLine.appendChild(el('span', 'cmd-tier-text', tierInfo.label));
    details.appendChild(metaLine);

    details.appendChild(el('div', 'cmd-summary', cmd.summary));
    details.appendChild(el('div', 'cmd-example-box', 'Como pedir: "' + cmd.example + '"'));

    row.appendChild(details);
    return row;
  }

  function renderCommands() {
    var list = document.getElementById('cmd-list');
    var pinnedList = document.getElementById('pinned-list');
    var pinnedSection = document.getElementById('pinned-section');
    var pinnedCountEl = document.getElementById('pinned-count');
    var allCountEl = document.getElementById('all-section-count');
    var countEl = document.getElementById('cmd-count');
    if (!list) return;

    list.innerHTML = '';
    if (pinnedList) pinnedList.innerHTML = '';

    var q = searchQuery.trim().toLowerCase();
    var filteredPinned = [];
    var filteredOthers = [];

    for (var i = 0; i < catalog.commands.length; i++) {
      var cmd = catalog.commands[i];
      if (activeCategory !== 'all' && cmd.category !== activeCategory) continue;
      if (q) {
        var hay = (cmd.title + ' ' + cmd.tool + ' ' + cmd.summary + ' ' + cmd.example).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      if (isPinned(cmd.tool)) {
        filteredPinned.push(cmd);
      } else {
        filteredOthers.push(cmd);
      }
    }

    var totalShown = filteredPinned.length + filteredOthers.length;
    if (countEl) {
      countEl.textContent = totalShown + ' de ' + catalog.commands.length + ' comandos';
    }
    if (allCountEl) {
      allCountEl.textContent = String(filteredOthers.length);
    }

    if (pinnedSection && pinnedList) {
      if (filteredPinned.length > 0) {
        pinnedSection.style.display = 'block';
        if (pinnedCountEl) pinnedCountEl.textContent = String(filteredPinned.length);
        for (var p = 0; p < filteredPinned.length; p++) {
          pinnedList.appendChild(buildCommandRow(filteredPinned[p], 'pin'));
        }
      } else {
        pinnedSection.style.display = 'none';
      }
    }

    if (filteredOthers.length === 0 && filteredPinned.length === 0) {
      list.appendChild(el('div', 'empty-msg', 'Nenhum comando encontrado para esse filtro.'));
      return;
    }

    if (filteredOthers.length === 0) {
      list.appendChild(el('div', 'empty-msg', 'Todos os comandos filtrados estão em Fixados acima.'));
      return;
    }

    for (var j = 0; j < filteredOthers.length; j++) {
      list.appendChild(buildCommandRow(filteredOthers[j], 'all'));
    }
  }

  function renderWorkflows() {
    var wrap = document.getElementById('wf-list');
    if (!wrap) return;
    wrap.innerHTML = '';

    for (var i = 0; i < catalog.workflows.length; i++) {
      (function (wf) {
        var item = el('div', 'wf-item');
        var head = el('div', 'wf-head');
        head.appendChild(el('span', 'cmd-title', wf.title));
        head.appendChild(el('span', 'wf-badge', wf.badge));
        item.appendChild(head);

        item.appendChild(el('div', 'cmd-summary', wf.description));
        item.appendChild(el('div', 'cmd-example-box', 'Prompt: "' + wf.prompt + '"'));

        var foot = el('div', 'cmd-meta-line');
        foot.appendChild(el('span', 'cmd-tier-text', 'Pronto para colar'));
        var copyBtn = el('button', 'copy-mini', 'Copiar fluxo');
        copyBtn.type = 'button';
        copyBtn.addEventListener('click', function () {
          copyText(wf.prompt, copyBtn, 'Fluxo copiado — cole no Antigravity');
        });
        foot.appendChild(copyBtn);
        item.appendChild(foot);

        wrap.appendChild(item);
      })(catalog.workflows[i]);
    }
  }

  function switchTab(tabName) {
    activeTab = tabName;
    var tabs = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var isCur = t.getAttribute('data-tab') === tabName;
      t.className = 'tab-btn' + (isCur ? ' active' : '');
    }

    var toolbar = document.getElementById('commands-toolbar');
    if (toolbar) {
      toolbar.style.display = tabName === 'commands' ? 'flex' : 'none';
    }

    var views = ['commands', 'workflows', 'logs'];
    for (var j = 0; j < views.length; j++) {
      var pane = document.getElementById('pane-' + views[j]);
      if (pane) {
        pane.style.display = views[j] === tabName ? 'block' : 'none';
      }
    }
  }

  function initCatalogUi() {
    if (initialized) return;
    initialized = true;

    initTheme();

    var tabCmd = document.getElementById('tab-btn-commands');
    var tabWf = document.getElementById('tab-btn-workflows');
    if (tabCmd) tabCmd.textContent = 'Comandos (' + catalog.commands.length + ')';
    if (tabWf) tabWf.textContent = 'Fluxos (' + catalog.workflows.length + ')';

    var tabBtns = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < tabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          switchTab(btn.getAttribute('data-tab'));
        });
      })(tabBtns[i]);
    }

    var searchInput = document.getElementById('cmd-search');
    var clearBtn = document.getElementById('cmd-search-clear');
    if (searchInput) {
      searchInput.addEventListener('input', function (ev) {
        searchQuery = ev.target.value || '';
        if (clearBtn) {
          clearBtn.className = 'search-clear' + (searchQuery ? ' visible' : '');
        }
        renderCommands();
      });
    }
    if (clearBtn && searchInput) {
      clearBtn.addEventListener('click', function () {
        searchQuery = '';
        searchInput.value = '';
        clearBtn.className = 'search-clear';
        renderCommands();
        searchInput.focus();
      });
    }

    var copyLogsBtn = document.getElementById('copy-logs-btn');
    if (copyLogsBtn) {
      copyLogsBtn.addEventListener('click', function () {
        var box = document.getElementById('log-box');
        var txt = box ? box.textContent : '';
        if (!txt) {
          showToast('Nenhum log para copiar');
          return;
        }
        copyText(txt, copyLogsBtn, 'Logs copiados');
      });
    }

    var clearLogsBtn = document.getElementById('clear-logs-btn');
    if (clearLogsBtn) {
      clearLogsBtn.addEventListener('click', function () {
        if (typeof window.PPRO_CLEAR_LOGS === 'function') {
          window.PPRO_CLEAR_LOGS();
        } else {
          var box = document.getElementById('log-box');
          if (box) box.textContent = '';
        }
        showToast('Logs limpos');
      });
    }

    initBackupsDrawer();

    renderPills();
    renderCommands();
    renderWorkflows();
    switchTab(activeTab);
  }

  var progressHideTimer = null;
  window.PPRO_UPDATE_PROGRESS = function (ev) {
    var wrap = document.getElementById('live-progress');
    var label = document.getElementById('progress-label');
    var pctEl = document.getElementById('progress-pct');
    var fill = document.getElementById('progress-fill');
    if (!wrap || !label || !pctEl || !fill) return;
    if (progressHideTimer) {
      clearTimeout(progressHideTimer);
      progressHideTimer = null;
    }
    var pct = Math.max(0, Math.min(100, Number(ev && ev.percent !== undefined ? ev.percent : 0)));
    label.textContent = (ev && ev.job ? ev.job + ' · ' : '') + (ev && ev.message ? ev.message : 'Processando...');
    pctEl.textContent = Math.round(pct) + '%';
    fill.style.width = pct + '%';
    wrap.className = 'progress-strip active';
    if (pct >= 100 || (ev && ev.active === false)) {
      progressHideTimer = setTimeout(function () {
        wrap.className = 'progress-strip';
      }, 2500);
    }
  };

  function renderBackupsList(data, listEl, subEl) {
    if (subEl) {
      subEl.textContent = 'Sequência ativa: ' + ((data && data.activeSequenceName) ? data.activeSequenceName : '-');
    }
    listEl.innerHTML = '';
    var items = (data && data.backups) ? data.backups : [];
    if (!items.length) {
      listEl.appendChild(el('div', 'empty-msg', 'Nenhum backup encontrado na pasta Backups.'));
      return;
    }
    for (var i = 0; i < items.length; i++) {
      (function (bk) {
        var row = el('div', 'backup-item');
        var nm = el('span', 'backup-name', bk.name);
        nm.title = bk.name;
        row.appendChild(nm);

        var acts = el('div', 'backup-actions');
        var openBtn = el('button', 'ghost-btn', 'Abrir');
        openBtn.type = 'button';
        openBtn.addEventListener('click', function () {
          if (typeof window.PPRO_RESTORE_BACKUP !== 'function') return;
          window.PPRO_RESTORE_BACKUP(bk.name, 'open', function (err) {
            if (err) showToast('Erro: ' + err.message);
            else {
              showToast('Backup aberto: ' + bk.name);
              var ov = document.getElementById('backups-overlay');
              if (ov) ov.className = 'backups-overlay';
            }
          });
        });
        acts.appendChild(openBtn);

        var cloneBtn = el('button', 'primary-btn', 'Clonar');
        cloneBtn.type = 'button';
        cloneBtn.addEventListener('click', function () {
          if (typeof window.PPRO_RESTORE_BACKUP !== 'function') return;
          window.PPRO_RESTORE_BACKUP(bk.name, 'clone_and_open', function (err, res) {
            if (err) showToast('Erro: ' + err.message);
            else {
              showToast('Clonado e ativado: ' + ((res && res.activeSequenceName) || bk.name));
              var ov = document.getElementById('backups-overlay');
              if (ov) ov.className = 'backups-overlay';
            }
          });
        });
        acts.appendChild(cloneBtn);
        row.appendChild(acts);
        listEl.appendChild(row);
      })(items[i]);
    }
  }

  function initBackupsDrawer() {
    var btn = document.getElementById('backups-btn');
    var overlay = document.getElementById('backups-overlay');
    var closeBtn = document.getElementById('backups-close-btn');
    var listEl = document.getElementById('backups-list');
    var subEl = document.getElementById('backups-active-seq');
    if (!btn || !overlay || !listEl) return;

    function closeOverlay() {
      overlay.className = 'backups-overlay';
    }

    if (closeBtn) closeBtn.addEventListener('click', closeOverlay);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) closeOverlay();
    });

    btn.addEventListener('click', function () {
      overlay.className = 'backups-overlay open';
      listEl.innerHTML = '';
      listEl.appendChild(el('div', 'empty-msg', 'Carregando backups do Premiere...'));
      if (typeof window.PPRO_LIST_BACKUPS !== 'function') {
        listEl.innerHTML = '';
        listEl.appendChild(el('div', 'empty-msg', 'Listagem de backups disponível via painel CEP.'));
        return;
      }
      window.PPRO_LIST_BACKUPS(function (err, data) {
        if (err) {
          listEl.innerHTML = '';
          listEl.appendChild(el('div', 'empty-msg', err.message || 'Erro ao ler backups.'));
          return;
        }
        renderBackupsList(data, listEl, subEl);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', initCatalogUi);
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initCatalogUi();
  }
})();

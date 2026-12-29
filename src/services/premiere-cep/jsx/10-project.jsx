PPRO_HANDLERS['system.ping'] = function () {
    return { pong: true, backend: 'cep', premiereVersion: app.version };
  };

PPRO_HANDLERS['system.info'] = function () {
    var qeOk = pproEnsureQE();
    var hasProj = Boolean(app.project);
    var seqName = hasProj && app.project.activeSequence ? app.project.activeSequence.name : null;
    return {
      backend: 'cep',
      premiereVersion: app.version,
      qeAvailable: qeOk,
      hasActiveProject: hasProj,
      projectName: hasProj ? app.project.name : null,
      projectPath: hasProj ? app.project.path : null,
      activeSequenceName: seqName
    };
  };

PPRO_HANDLERS['project.inspect'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var items = [];
    pproCollectProjectItems(app.project.rootItem, items, params.maxDepth || 6, 0);
    var seqs = [];
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      var s = app.project.sequences[i];
      seqs.push({ name: s.name, sequenceID: s.sequenceID });
    }
    return {
      name: app.project.name,
      path: app.project.path,
      sequences: seqs,
      items: items
    };
  };

PPRO_HANDLERS['project.findItems'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var all = [];
    pproCollectProjectItems(app.project.rootItem, all, 10, 0);
    var q = String(params.query || '').toLowerCase();
    var filtered = [];
    for (var i = 0; i < all.length; i++) {
      var it = all[i];
      if (!q || String(it.name).toLowerCase().indexOf(q) !== -1 || String(it.mediaPath).toLowerCase().indexOf(q) !== -1) {
        filtered.push(it);
      }
    }
    return { items: filtered };
  };

PPRO_HANDLERS['project.organizeBins'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var bins = params.bins || [];
    var created = [];
    for (var i = 0; i < bins.length; i++) {
      var parts = String(bins[i]).split('/');
      var cur = app.project.rootItem;
      for (var p = 0; p < parts.length; p++) {
        if (parts[p]) {
          cur = pproFindOrCreateBin(cur, parts[p]);
        }
      }
      created.push(bins[i]);
    }
    return { createdBins: created };
  };

PPRO_HANDLERS['project.importMedia'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var paths = params.paths || [];
    var targetBin = app.project.rootItem;
    if (params.targetBin) {
      var parts = String(params.targetBin).split('/');
      for (var p = 0; p < parts.length; p++) {
        if (parts[p]) targetBin = pproFindOrCreateBin(targetBin, parts[p]);
      }
    }
    var ok = app.project.importFiles(paths, Boolean(params.suppressUI !== false), targetBin, Boolean(params.importAsNumberedStills));
    return { imported: Boolean(ok), count: paths.length, targetBin: targetBin.name };
  };

PPRO_HANDLERS['project.manageAssets'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var item = pproFindProjectItem(app.project.rootItem, params.itemName, params.nodeId);
    if (!item) throw new Error('Project item not found');
    if (params.action === 'set_label' && params.colorLabel !== undefined) {
      item.setColorLabel(Number(params.colorLabel));
    } else if (params.action === 'rename' && params.newName) {
      item.name = String(params.newName);
    } else if (params.action === 'attach_proxy' && params.proxyPath) {
      item.attachProxy(String(params.proxyPath), 0);
    } else if (params.action === 'move_to_bin' && params.targetBin) {
      var bin = pproFindOrCreateBin(app.project.rootItem, String(params.targetBin));
      item.moveBin(bin);
    }
    return { itemName: item.name, nodeId: item.nodeId };
  };

PPRO_HANDLERS['project.importFcpxml'] = function (params) {
    if (!app.project) throw new Error('No active project');
    var targetBin = app.project.rootItem;
    if (params.targetBin) {
      targetBin = pproFindOrCreateBin(app.project.rootItem, String(params.targetBin));
    }
    var ok = app.project.importFiles([String(params.xmlPath)], true, targetBin, false);
    return { imported: Boolean(ok), xmlPath: params.xmlPath, targetBin: targetBin.name };
  };

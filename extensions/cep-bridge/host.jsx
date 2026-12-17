/* Premiere Pro Studio MCP - ExtendScript Host (Strictly ES3) */

var PPRO_TICKS_PER_SECOND = 254016000000;

var PPRO_JSON = {
  stringify: function (val) {
    var t = typeof val;
    if (val === null || val === undefined) return 'null';
    if (t === 'number') return isFinite(val) ? String(val) : 'null';
    if (t === 'boolean') return val ? 'true' : 'false';
    if (t === 'string') {
      return '"' + val
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\t/g, '\\t') + '"';
    }
    if (val instanceof Array) {
      var out = [];
      for (var i = 0; i < val.length; i++) {
        out.push(PPRO_JSON.stringify(val[i]));
      }
      return '[' + out.join(',') + ']';
    }
    if (t === 'object') {
      var pairs = [];
      for (var k in val) {
        if (val.hasOwnProperty(k) && typeof val[k] !== 'function' && val[k] !== undefined) {
          pairs.push(PPRO_JSON.stringify(String(k)) + ':' + PPRO_JSON.stringify(val[k]));
        }
      }
      return '{' + pairs.join(',') + '}';
    }
    return 'null';
  },
  parse: function (str) {
    return eval('(' + str + ')');
  }
};

function pproOk(data) {
  return PPRO_JSON.stringify({ ok: true, data: data });
}

function pproErr(code, message) {
  return PPRO_JSON.stringify({
    ok: false,
    error: { code: code || 'EXECUTION_ERROR', message: String(message) }
  });
}

function pproEnsureQE() {
  try {
    if (typeof qe === 'undefined' || !qe) {
      app.enableQE();
    }
    return typeof qe !== 'undefined' && qe !== null;
  } catch (e) {
    return false;
  }
}

function pproSecondsToTime(sec) {
  var t = new Time();
  t.seconds = Number(sec || 0);
  return t;
}

function pproSecondsToTimecode(sec, fps) {
  var rate = fps && fps > 0 ? fps : 30;
  var totalFrames = Math.round(Number(sec || 0) * rate);
  var rFps = Math.round(rate);
  var frames = totalFrames % rFps;
  var totalSec = Math.floor(totalFrames / rFps);
  var s = totalSec % 60;
  var totalMin = Math.floor(totalSec / 60);
  var m = totalMin % 60;
  var h = Math.floor(totalMin / 60);
  function pad(n) { return (n < 10 ? '0' : '') + String(n); }
  return pad(h) + ':' + pad(m) + ':' + pad(s) + ':' + pad(frames);
}

function pproGetSeqFps(seq) {
  try {
    var settings = seq.getSettings();
    if (settings && settings.videoFrameRate && settings.videoFrameRate.seconds > 0) {
      return 1 / settings.videoFrameRate.seconds;
    }
  } catch (e) {}
  try {
    if (seq.timebase) {
      var tb = Number(seq.timebase);
      if (tb > 0) return PPRO_TICKS_PER_SECOND / tb;
    }
  } catch (e2) {}
  return 30;
}

function pproGetActiveSequence(seqName) {
  if (!app.project) throw new Error('No active Premiere Pro project.');
  if (seqName) {
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      if (app.project.sequences[i].name === seqName) {
        return app.project.sequences[i];
      }
    }
    throw new Error('Sequence not found: ' + seqName);
  }
  if (!app.project.activeSequence) {
    throw new Error('No active sequence open in timeline.');
  }
  return app.project.activeSequence;
}

function pproCollectProjectItems(bin, results, maxDepth, depth) {
  if (!bin || !bin.children || depth > maxDepth) return;
  for (var i = 0; i < bin.children.numItems; i++) {
    var item = bin.children[i];
    var mediaPath = '';
    try { mediaPath = item.getMediaPath(); } catch (e) {}
    var labelIdx = -1;
    try { labelIdx = item.getColorLabel(); } catch (e2) {}
    var hasProxy = false;
    try { hasProxy = item.hasProxy(); } catch (e3) {}
    results.push({
      name: item.name,
      nodeId: item.nodeId,
      type: item.type,
      treePath: item.treePath,
      mediaPath: mediaPath,
      colorLabel: labelIdx,
      hasProxy: hasProxy
    });
    if (item.type === ProjectItemType.BIN) {
      pproCollectProjectItems(item, results, maxDepth, depth + 1);
    }
  }
}

function pproFindProjectItem(bin, queryName, nodeId) {
  if (!bin || !bin.children) return null;
  for (var i = 0; i < bin.children.numItems; i++) {
    var item = bin.children[i];
    if (nodeId && item.nodeId === nodeId) return item;
    if (queryName && item.name === queryName) return item;
    if (item.type === ProjectItemType.BIN) {
      var found = pproFindProjectItem(item, queryName, nodeId);
      if (found) return found;
    }
  }
  return null;
}

function pproFindOrCreateBin(parentBin, binName) {
  for (var i = 0; i < parentBin.children.numItems; i++) {
    var child = parentBin.children[i];
    if (child.type === ProjectItemType.BIN && child.name === binName) {
      return child;
    }
  }
  return parentBin.createBin(binName);
}

function pproFindSequenceProjectItem(bin, seqName) {
  if (!bin || !bin.children) return null;
  for (var i = 0; i < bin.children.numItems; i++) {
    var item = bin.children[i];
    if (item.type === ProjectItemType.BIN) {
      var nested = pproFindSequenceProjectItem(item, seqName);
      if (nested) return nested;
    } else if (item.name === seqName) {
      var isSeq = false;
      try {
        if (typeof item.isSequence === 'function') isSeq = item.isSequence();
        else isSeq = true;
      } catch (e) { isSeq = true; }
      if (isSeq) return item;
    }
  }
  return null;
}

var PPRO_COMP_ALIASES = {
  'motion': ['ae.adbe motion', 'adbe motion', 'motion', 'movimento', 'movimiento'],
  'opacity': ['ae.adbe opacity', 'adbe opacity', 'opacity', 'opacidade', 'opacidad'],
  'lumetri color': ['ae.adbe lumetri', 'adbe lumetri', 'lumetri color', 'cor de lumetri', 'color de lumetri'],
  'volume': ['ae.adbe volume', 'adbe volume', 'volume', 'volumen'],
  'transform': ['ae.adbe geometry2', 'adbe geometry2', 'transform', 'transformação', 'transformar'],
  'crop': ['ae.adbe crop', 'adbe crop', 'crop', 'cortar', 'recortar']
};

var PPRO_PROP_ALIASES = {
  'scale': ['ae.adbe scale', 'scale', 'escala'],
  'position': ['ae.adbe position', 'position', 'posição', 'posición'],
  'rotation': ['ae.adbe rotate', 'rotation', 'rotação', 'rotación'],
  'anchor point': ['ae.adbe anchor point', 'anchor point', 'ponto de ancoragem', 'punto de anclaje'],
  'opacity': ['ae.adbe opacity', 'opacity', 'opacidade', 'opacidad'],
  'level': ['ae.adbe level', 'level', 'nível', 'nivel'],
  'top': ['top', 'superior', 'arriba'],
  'bottom': ['bottom', 'inferior', 'abajo'],
  'left': ['left', 'esquerda', 'izquierda'],
  'right': ['right', 'direita', 'derecha'],
  'exposure': ['exposure', 'exposição', 'exposición'],
  'contrast': ['contrast', 'contraste'],
  'highlights': ['highlights', 'realces', 'iluminaciones'],
  'shadows': ['shadows', 'sombras'],
  'whites': ['whites', 'brancos', 'blancos'],
  'blacks': ['blacks', 'pretos', 'negros'],
  'temperature': ['temperature', 'temperatura'],
  'tint': ['tint', 'matiz', 'tinte'],
  'saturation': ['saturation', 'saturação', 'saturación'],
  'vibrance': ['vibrance', 'vibração', 'intensidad'],
  'lut': ['ae.adbe lut', 'input lut', 'lut de entrada', 'look', 'lut']
};

function pproMatchesAlias(candDisplay, candMatch, targetName, aliasMap) {
  var lowerTarget = String(targetName || '').toLowerCase();
  var d = String(candDisplay || '').toLowerCase();
  var m = String(candMatch || '').toLowerCase();
  if (d === lowerTarget || (m && m === lowerTarget)) return true;
  var aliases = aliasMap[lowerTarget];
  if (aliases) {
    for (var i = 0; i < aliases.length; i++) {
      if (d === aliases[i] || (m && m === aliases[i])) return true;
    }
  }
  return false;
}

function pproFindComponent(clip, componentName) {
  if (!clip || !clip.components) return null;
  for (var c = 0; c < clip.components.numItems; c++) {
    var cand = clip.components[c];
    if (pproMatchesAlias(cand.displayName, cand.matchName, componentName, PPRO_COMP_ALIASES)) {
      return cand;
    }
  }
  return null;
}

function pproFindProperty(comp, propertyName) {
  if (!comp || !comp.properties) return null;
  for (var p = 0; p < comp.properties.numItems; p++) {
    var cand = comp.properties[p];
    if (pproMatchesAlias(cand.displayName, cand.matchName, propertyName, PPRO_PROP_ALIASES)) {
      return cand;
    }
  }
  return null;
}

function pproFindAudioTransition(preferredNames) {
  if (!pproEnsureQE()) return null;
  for (var i = 0; i < preferredNames.length; i++) {
    try {
      var tr = qe.project.getAudioTransitionByName(preferredNames[i]);
      if (tr) return tr;
    } catch (e) {}
  }
  try {
    var list = qe.project.getAudioTransitionList();
    if (list && list.length > 0) {
      for (var j = 0; j < list.length; j++) {
        var nameLower = String(list[j]).toLowerCase();
        if (nameLower.indexOf('constant power') !== -1 || nameLower.indexOf('potência constante') !== -1 || nameLower.indexOf('potencia constante') !== -1) {
          return qe.project.getAudioTransitionByName(list[j]);
        }
      }
    }
  } catch (e2) {}
  return null;
}

function pproFindVideoTransition(preferredNames) {
  if (!pproEnsureQE()) return null;
  for (var i = 0; i < preferredNames.length; i++) {
    try {
      var tr = qe.project.getVideoTransitionByName(preferredNames[i]);
      if (tr) return tr;
    } catch (e) {}
  }
  try {
    var list = qe.project.getVideoTransitionList();
    if (list && list.length > 0) {
      for (var j = 0; j < list.length; j++) {
        var nameLower = String(list[j]).toLowerCase();
        if (nameLower.indexOf('cross dissolve') !== -1 || nameLower.indexOf('dissolução cruzada') !== -1 || nameLower.indexOf('disolución cruzada') !== -1) {
          return qe.project.getVideoTransitionByName(list[j]);
        }
      }
    }
  } catch (e2) {}
  return null;
}

function pproApplyKeyframesToClip(clip, componentName, propertyName, kfs, staticValue, timeMode) {
  var comp = pproFindComponent(clip, componentName);
  if (!comp) throw new Error('Component not found: ' + componentName);
  var prop = pproFindProperty(comp, propertyName);
  if (!prop) throw new Error('Property not found: ' + propertyName);

  if (staticValue !== undefined && (!kfs || kfs.length === 0)) {
    if (prop.isTimeVarying()) prop.setTimeVarying(false);
    prop.setValue(staticValue, 1);
    return { property: prop.displayName, keyframesSet: 0 };
  }

  var mode = timeMode || 'clip_relative';
  var clipInSec = clip.inPoint ? clip.inPoint.seconds : 0;
  var clipStartSec = clip.start ? clip.start.seconds : 0;
  var clipEndSec = clip.end ? clip.end.seconds : clipStartSec;
  var clipDurSec = clipEndSec - clipStartSec;
  var applied = 0;

  if (kfs && kfs.length > 0) {
    if (!prop.isTimeVarying()) prop.setTimeVarying(true);
    for (var k = 0; k < kfs.length; k++) {
      var kf = kfs[k];
      var rawT = Number(kf.timeSec || 0);
      var keySec;
      if (mode === 'source') {
        keySec = rawT;
      } else if (mode === 'sequence') {
        if (rawT < clipStartSec - 0.1 || rawT > clipEndSec + 0.1) continue;
        var rel = Math.max(0, Math.min(clipDurSec, rawT - clipStartSec));
        keySec = clipInSec + rel;
      } else {
        keySec = clipInSec + rawT;
      }
      var t = pproSecondsToTime(keySec);
      prop.addKey(t);
      prop.setValueAtKey(t, kf.value, 1);
      if (kf.interpolation && typeof prop.setInterpolationTypeAtKey === 'function') {
        try {
          prop.setInterpolationTypeAtKey(t, pproInterpToCode(kf.interpolation));
        } catch (eInterp) {}
      }
      applied++;
    }
  }
  return { property: prop.displayName, keyframesSet: applied };
}

function pproSaveAndLockAudioTracks(seq) {
  var states = [];
  for (var i = 0; i < seq.audioTracks.numTracks; i++) {
    var tr = seq.audioTracks[i];
    states.push(tr.isLocked());
    if (!tr.isLocked()) {
      try { tr.setLocked(1); } catch (eLock) {}
    }
  }
  return states;
}

function pproRestoreAudioTrackLocks(seq, states) {
  for (var i = 0; i < states.length && i < seq.audioTracks.numTracks; i++) {
    try { seq.audioTracks[i].setLocked(states[i] ? 1 : 0); } catch (eUnlock) {}
  }
}

function pproSerializeClip(clip, index, includeComponents) {
  var comps = [];
  if (includeComponents && clip.components) {
    for (var c = 0; c < clip.components.numItems; c++) {
      var comp = clip.components[c];
      var props = [];
      if (comp.properties) {
        for (var p = 0; p < comp.properties.numItems; p++) {
          var prop = comp.properties[p];
          var val = null;
          try { val = prop.getValue(); } catch (e) {}
          var tv = false;
          try { tv = prop.isTimeVarying(); } catch (e2) {}
          props.push({
            index: p,
            displayName: prop.displayName,
            matchName: prop.matchName || '',
            value: val,
            isTimeVarying: tv
          });
        }
      }
      comps.push({
        index: c,
        displayName: comp.displayName,
        matchName: comp.matchName || '',
        properties: props
      });
    }
  }
  var mediaPath = '';
  try {
    if (clip.projectItem) mediaPath = clip.projectItem.getMediaPath();
  } catch (e3) {}
  var disabled = false;
  try { disabled = clip.isDisabled(); } catch (e4) {}

  var obj = {
    index: index,
    name: clip.name,
    nodeId: clip.nodeId || '',
    startSec: clip.start ? clip.start.seconds : 0,
    endSec: clip.end ? clip.end.seconds : 0,
    durationSec: clip.duration ? clip.duration.seconds : 0,
    inPointSec: clip.inPoint ? clip.inPoint.seconds : 0,
    outPointSec: clip.outPoint ? clip.outPoint.seconds : 0,
    disabled: disabled,
    mediaPath: mediaPath
  };
  if (includeComponents) {
    obj.components = comps;
  }
  return obj;
}

function pproGetClip(seq, trackType, trackIndex, clipIndex) {
  var tracks = trackType === 'audio' ? seq.audioTracks : seq.videoTracks;
  if (trackIndex < 0 || trackIndex >= tracks.numTracks) {
    throw new Error('Track index out of range: ' + trackIndex);
  }
  var track = tracks[trackIndex];
  if (clipIndex < 0 || clipIndex >= track.clips.numItems) {
    throw new Error('Clip index out of range: ' + clipIndex);
  }
  return track.clips[clipIndex];
}

function pproFindOrAddEffect(seq, trackType, trackIndex, clipIndex, effectName) {
  var clip = pproGetClip(seq, trackType, trackIndex, clipIndex);
  var existingComp = pproFindComponent(clip, effectName);
  if (existingComp) {
    return { clip: clip, component: existingComp, added: false };
  }
  if (!pproEnsureQE()) {
    throw new Error('QE DOM unavailable to add effect: ' + effectName);
  }
  var qeSeq = qe.project.getActiveSequence();
  var qeTrack = trackType === 'audio' ? qeSeq.getAudioTrackAt(trackIndex) : qeSeq.getVideoTrackAt(trackIndex);
  var qeClip = qeTrack.getItemAt(clipIndex);
  var aliases = [effectName];
  var extra = PPRO_COMP_ALIASES[String(effectName || '').toLowerCase()];
  if (extra) {
    for (var ai = 0; ai < extra.length; ai++) aliases.push(extra[ai]);
  }
  var effectObj = null;
  for (var n = 0; n < aliases.length; n++) {
    try {
      effectObj = trackType === 'audio'
        ? qe.project.getAudioEffectByName(aliases[n])
        : qe.project.getVideoEffectByName(aliases[n]);
      if (effectObj) break;
    } catch (eFind) {}
  }
  if (!effectObj) {
    throw new Error('Effect not found in Premiere Pro: ' + effectName);
  }
  if (trackType === 'audio') {
    qeClip.addAudioEffect(effectObj);
  } else {
    qeClip.addVideoEffect(effectObj);
  }
  // Re-fetch component from standard DOM
  clip = pproGetClip(seq, trackType, trackIndex, clipIndex);
  var addedComp = pproFindComponent(clip, effectName);
  if (addedComp) {
    return { clip: clip, component: addedComp, added: true };
  }
  return { clip: clip, component: clip.components[clip.components.numItems - 1], added: true };
}

function pproDbToPremiereLevel(db) {
  return Math.pow(10, (Number(db) - 15) / 20);
}

function pproPremiereLevelToDb(level) {
  var val = Number(level);
  if (isNaN(val) || val <= 0.00001) return -60;
  return Math.round(((20 * Math.log(val) / Math.LN10) + 15) * 100) / 100;
}

function pproInterpToCode(name) {
  if (name === 'linear') return 0;
  if (name === 'hold') return 4;
  return 5; // bezier / ease_in / ease_out / ease_in_out
}

function pproFormatDateTag() {
  var d = new Date();
  function pad(n) { return (n < 10 ? '0' : '') + String(n); }
  return String(d.getFullYear()) +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) + '_' +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds());
}

var PPRO_HANDLERS = {
  'system.ping': function () {
    return { pong: true, backend: 'cep', premiereVersion: app.version };
  },

  'system.info': function () {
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
  },

  'project.inspect': function (params) {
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
  },

  'project.findItems': function (params) {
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
  },

  'project.organizeBins': function (params) {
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
  },

  'project.importMedia': function (params) {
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
  },

  'project.manageAssets': function (params) {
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
  },

  'sequence.inspect': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var fps = pproGetSeqFps(seq);
    var pos = seq.getPlayerPosition();
    var incComp = Boolean(params.includeComponents);
    var incEmpty = Boolean(params.includeEmptyTracks);
    var videoTracks = [];
    for (var v = 0; v < seq.videoTracks.numTracks; v++) {
      var vt = seq.videoTracks[v];
      if (!incEmpty && vt.clips.numItems === 0) continue;
      var vClips = [];
      for (var vc = 0; vc < vt.clips.numItems; vc++) {
        vClips.push(pproSerializeClip(vt.clips[vc], vc, incComp));
      }
      videoTracks.push({
        index: v,
        name: vt.name,
        isMuted: vt.isMuted(),
        isLocked: vt.isLocked(),
        clips: vClips
      });
    }
    var audioTracks = [];
    for (var a = 0; a < seq.audioTracks.numTracks; a++) {
      var at = seq.audioTracks[a];
      if (!incEmpty && at.clips.numItems === 0) continue;
      var aClips = [];
      for (var ac = 0; ac < at.clips.numItems; ac++) {
        aClips.push(pproSerializeClip(at.clips[ac], ac, incComp));
      }
      audioTracks.push({
        index: a,
        name: at.name,
        isMuted: at.isMuted(),
        isLocked: at.isLocked(),
        clips: aClips
      });
    }
    var markers = [];
    if (seq.markers) {
      var m = seq.markers.getFirstMarker();
      while (m) {
        markers.push({
          name: m.name,
          comments: m.comments,
          type: m.type,
          startSec: m.start ? m.start.seconds : 0,
          endSec: m.end ? m.end.seconds : 0
        });
        m = seq.markers.getNextMarker(m);
      }
    }
    return {
      name: seq.name,
      sequenceID: seq.sequenceID,
      width: seq.frameSizeHorizontal,
      height: seq.frameSizeVertical,
      fps: fps,
      timebase: seq.timebase,
      endSec: seq.end ? Number(seq.end) / PPRO_TICKS_PER_SECOND : 0,
      playheadSec: pos ? pos.seconds : 0,
      videoTracks: videoTracks,
      audioTracks: audioTracks,
      markers: markers
    };
  },

  'sequence.createOrClone': function (params) {
    if (!app.project) throw new Error('No active project');
    var action = params.action || 'clone';
    if (action === 'clone') {
      var src = pproGetActiveSequence(params.sequenceName);
      var newName = params.newName || (src.name + '__BACKUP_' + pproFormatDateTag());
      var existingIds = {};
      for (var si = 0; si < app.project.sequences.numSequences; si++) {
        existingIds[app.project.sequences[si].sequenceID] = true;
      }
      var cloned = src.clone();
      if (!cloned) {
        for (var sj = 0; sj < app.project.sequences.numSequences; sj++) {
          var cand = app.project.sequences[sj];
          if (!existingIds[cand.sequenceID]) {
            cloned = cand;
            break;
          }
        }
      }
      if (cloned && cloned.name !== undefined) {
        cloned.name = newName;
      }
      var targetBinName = params.targetBin || (params.isBackup ? 'Backups' : '');
      var movedToBin = '';
      if (targetBinName && cloned) {
        try {
          var backupBin = pproFindOrCreateBin(app.project.rootItem, String(targetBinName));
          var seqItem = cloned.projectItem || pproFindSequenceProjectItem(app.project.rootItem, cloned.name);
          if (seqItem && backupBin && typeof seqItem.moveBin === 'function') {
            seqItem.moveBin(backupBin);
            movedToBin = String(targetBinName);
          }
        } catch (eBin) {}
      }
      if (params.width && params.height && cloned) {
        try {
          var s = cloned.getSettings();
          s.videoFrameWidth = Number(params.width);
          s.videoFrameHeight = Number(params.height);
          cloned.setSettings(s);
        } catch (e) {}
      }
      if (params.activate === false) {
        app.project.activeSequence = src;
      } else if (cloned) {
        app.project.activeSequence = cloned;
      }
      return {
        action: 'clone',
        name: cloned ? cloned.name : newName,
        targetBin: movedToBin || null,
        width: cloned ? cloned.frameSizeHorizontal : params.width,
        height: cloned ? cloned.frameSizeVertical : params.height
      };
    }
    if (action === 'create') {
      var seqName = params.newName || ('Sequence_' + pproFormatDateTag());
      var created = app.project.createNewSequence(seqName, 'ppro-studio-' + pproFormatDateTag());
      if (created && (params.width || params.height)) {
        try {
          var settings = created.getSettings();
          if (params.width) settings.videoFrameWidth = Number(params.width);
          if (params.height) settings.videoFrameHeight = Number(params.height);
          created.setSettings(settings);
        } catch (e2) {}
      }
      if (created && params.activate !== false) {
        app.project.activeSequence = created;
      }
      return {
        action: 'create',
        name: created ? created.name : seqName,
        width: created ? created.frameSizeHorizontal : params.width,
        height: created ? created.frameSizeVertical : params.height
      };
    }
    throw new Error('Unknown sequence action: ' + action);
  },

  'sequence.setPlayhead': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var ticks = String(Math.round(Number(params.timeSec || 0) * PPRO_TICKS_PER_SECOND));
    seq.setPlayerPosition(ticks);
    return { playheadSec: Number(params.timeSec || 0) };
  },

  'timeline.insertMedia': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var item = pproFindProjectItem(app.project.rootItem, params.itemName, params.nodeId);
    if (!item && params.filePath) {
      app.project.importFiles([params.filePath], true, app.project.rootItem, false);
      var baseName = String(params.filePath).replace(/^.*[\\\/]/, '');
      item = pproFindProjectItem(app.project.rootItem, baseName, null);
    }
    if (!item) throw new Error('Media item not found for insertion');
    var vTrackIdx = Number(params.videoTrackIndex !== undefined ? params.videoTrackIndex : 0);
    if (vTrackIdx < 0 || vTrackIdx >= seq.videoTracks.numTracks) {
      throw new Error('Video track index out of range: ' + vTrackIdx);
    }
    var t = pproSecondsToTime(params.timeSec || 0);
    var track = seq.videoTracks[vTrackIdx];
    if (params.overwrite) {
      track.overwriteClip(item, t);
    } else {
      track.insertClip(item, t);
    }
    return { inserted: item.name, timeSec: Number(params.timeSec || 0), videoTrackIndex: vTrackIdx };
  },

  'timeline.editClips': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var fps = pproGetSeqFps(seq);
    var ops = params.operations || [];
    var applied = [];

    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.action === 'razor') {
        if (!pproEnsureQE()) throw new Error('QE DOM required for razor');
        var qeSeq = qe.project.getActiveSequence();
        var tc = pproSecondsToTimecode(op.timeSec, fps);
        if (op.trackType === 'video' || op.trackType === 'both') {
          var vCount = op.trackIndex !== undefined ? 1 : qeSeq.numVideoTracks;
          var vStart = op.trackIndex !== undefined ? op.trackIndex : 0;
          for (var vt = vStart; vt < vStart + vCount; vt++) {
            qeSeq.getVideoTrackAt(vt).razor(tc);
          }
        }
        if (op.trackType === 'audio' || op.trackType === 'both') {
          var aCount = op.trackIndex !== undefined ? 1 : qeSeq.numAudioTracks;
          var aStart = op.trackIndex !== undefined ? op.trackIndex : 0;
          for (var at = aStart; at < aStart + aCount; at++) {
            qeSeq.getAudioTrackAt(at).razor(tc);
          }
        }
        applied.push({ action: 'razor', timecode: tc });
      } else if (op.action === 'ripple_delete' || op.action === 'remove') {
        var clipR = pproGetClip(seq, op.trackType || 'video', op.trackIndex || 0, op.clipIndex || 0);
        clipR.remove(op.action === 'ripple_delete', op.alignToVideo !== false);
        applied.push({ action: op.action, clipIndex: op.clipIndex });
      } else if (op.action === 'trim') {
        var clipT = pproGetClip(seq, op.trackType || 'video', op.trackIndex || 0, op.clipIndex || 0);
        if (op.startSec !== undefined) clipT.start = pproSecondsToTime(op.startSec);
        if (op.endSec !== undefined) clipT.end = pproSecondsToTime(op.endSec);
        if (op.inPointSec !== undefined) clipT.inPoint = pproSecondsToTime(op.inPointSec);
        if (op.outPointSec !== undefined) clipT.outPoint = pproSecondsToTime(op.outPointSec);
        applied.push({ action: 'trim', clipIndex: op.clipIndex });
      } else if (op.action === 'move') {
        var clipM = pproGetClip(seq, op.trackType || 'video', op.trackIndex || 0, op.clipIndex || 0);
        clipM.move(Number(op.deltaSec || 0));
        applied.push({ action: 'move', deltaSec: op.deltaSec });
      } else if (op.action === 'enable') {
        var clipE = pproGetClip(seq, op.trackType || 'video', op.trackIndex || 0, op.clipIndex || 0);
        clipE.setDisabled(!Boolean(op.enabled));
        applied.push({ action: 'enable', enabled: Boolean(op.enabled) });
      } else if (op.action === 'speed') {
        if (!pproEnsureQE()) throw new Error('QE DOM required for speed change');
        var qeSeqS = qe.project.getActiveSequence();
        var qeTr = (op.trackType === 'audio')
          ? qeSeqS.getAudioTrackAt(op.trackIndex || 0)
          : qeSeqS.getVideoTrackAt(op.trackIndex || 0);
        var qeCl = qeTr.getItemAt(op.clipIndex || 0);
        if (typeof qeCl.setSpeed === 'function') {
          qeCl.setSpeed(Number(op.speedPercent) / 100);
        }
        applied.push({ action: 'speed', speedPercent: op.speedPercent });
      } else if (op.action === 'batch_keep_ranges') {
        if (!pproEnsureQE()) throw new Error('QE DOM required for batch_keep_ranges');
        var keep = op.keepRanges || [];
        var qeSeqB = qe.project.getActiveSequence();
        // Razor at all cut boundaries first (skipping locked tracks so music beds remain intact)
        for (var k = 0; k < keep.length; k++) {
          var tcS = pproSecondsToTimecode(keep[k].startSec, fps);
          var tcE = pproSecondsToTimecode(keep[k].endSec, fps);
          for (var vti = 0; vti < qeSeqB.numVideoTracks; vti++) {
            if (seq.videoTracks[vti].isLocked()) continue;
            qeSeqB.getVideoTrackAt(vti).razor(tcS);
            qeSeqB.getVideoTrackAt(vti).razor(tcE);
          }
          for (var ati = 0; ati < qeSeqB.numAudioTracks; ati++) {
            if (seq.audioTracks[ati].isLocked()) continue;
            qeSeqB.getAudioTrackAt(ati).razor(tcS);
            qeSeqB.getAudioTrackAt(ati).razor(tcE);
          }
        }
        // 2-pass ripple-safe pruner: collect targets BEFORE any remove() shifts linked clips
        var doRipple = op.ripple !== false;
        var videoToDelete = [];
        var audioToDelete = [];
        function isMidInsideKeep(cItem) {
          var mid = (cItem.start.seconds + cItem.end.seconds) / 2;
          for (var kr = 0; kr < keep.length; kr++) {
            if (mid >= keep[kr].startSec - 0.01 && mid <= keep[kr].endSec + 0.01) {
              return true;
            }
          }
          return false;
        }
        for (var vIdx = 0; vIdx < seq.videoTracks.numTracks; vIdx++) {
          var vtObj = seq.videoTracks[vIdx];
          if (vtObj.isLocked()) continue;
          for (var vci = 0; vci < vtObj.clips.numItems; vci++) {
            if (!isMidInsideKeep(vtObj.clips[vci])) {
              videoToDelete.push(vtObj.clips[vci]);
            }
          }
        }
        for (var aIdx = 0; aIdx < seq.audioTracks.numTracks; aIdx++) {
          var atObj = seq.audioTracks[aIdx];
          if (atObj.isLocked()) continue;
          for (var aci = 0; aci < atObj.clips.numItems; aci++) {
            var aClip = atObj.clips[aci];
            if (!isMidInsideKeep(aClip)) {
              audioToDelete.push({ track: atObj, clip: aClip, nodeId: aClip.nodeId || '' });
            }
          }
        }
        for (var dv = videoToDelete.length - 1; dv >= 0; dv--) {
          try {
            videoToDelete[dv].remove(doRipple, false);
          } catch (eRmV) {}
        }
        for (var da = audioToDelete.length - 1; da >= 0; da--) {
          var aEntry = audioToDelete[da];
          var stillPresent = false;
          try {
            for (var chk = 0; chk < aEntry.track.clips.numItems; chk++) {
              var candClip = aEntry.track.clips[chk];
              if (candClip === aEntry.clip || (aEntry.nodeId && candClip.nodeId === aEntry.nodeId)) {
                stillPresent = true;
                break;
              }
            }
            if (stillPresent) {
              aEntry.clip.remove(doRipple, false);
            }
          } catch (eRmA) {}
        }
        applied.push({ action: 'batch_keep_ranges', keptCount: keep.length });
      }
    }
    return { applied: applied };
  },

  'timeline.manageMarkers': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var action = params.action || 'create';
    if (action === 'list') {
      var list = [];
      var m = seq.markers.getFirstMarker();
      while (m) {
        list.push({
          name: m.name,
          comments: m.comments,
          startSec: m.start.seconds,
          endSec: m.end.seconds
        });
        m = seq.markers.getNextMarker(m);
      }
      return { markers: list };
    }
    if (action === 'create') {
      var entries = params.markers || [{
        timeSec: params.timeSec || 0,
        durationSec: params.durationSec || 0,
        name: params.name || 'Marker',
        comments: params.comments || '',
        colorIndex: params.colorIndex
      }];
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var marker = seq.markers.createMarker(Number(entry.timeSec || 0));
        marker.name = String(entry.name || 'Marker');
        marker.comments = String(entry.comments || '');
        if (entry.durationSec && entry.durationSec > 0) {
          marker.end = pproSecondsToTime(Number(entry.timeSec || 0) + Number(entry.durationSec));
        }
        if (entry.colorIndex !== undefined && typeof marker.setColorByIndex === 'function') {
          marker.setColorByIndex(Number(entry.colorIndex));
        }
      }
      return { created: entries.length };
    }
    if (action === 'clear') {
      var cur = seq.markers.getFirstMarker();
      var count = 0;
      while (cur) {
        var nxt = seq.markers.getNextMarker(cur);
        seq.markers.deleteMarker(cur);
        count++;
        cur = nxt;
      }
      return { deleted: count };
    }
    throw new Error('Unknown marker action: ' + action);
  },

  'timeline.manageTracks': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var tracks = params.trackType === 'audio' ? seq.audioTracks : seq.videoTracks;
    var track = tracks[Number(params.trackIndex || 0)];
    if (!track) throw new Error('Track not found');
    if (params.muted !== undefined) track.setMute(Boolean(params.muted) ? 1 : 0);
    if (params.locked !== undefined) track.setLocked(Boolean(params.locked) ? 1 : 0);
    return {
      trackType: params.trackType || 'video',
      trackIndex: Number(params.trackIndex || 0),
      isMuted: track.isMuted(),
      isLocked: track.isLocked()
    };
  },

  'effects.listAvailable': function () {
    if (!pproEnsureQE()) throw new Error('QE DOM unavailable');
    return {
      videoEffects: qe.project.getVideoEffectList() || [],
      audioEffects: qe.project.getAudioEffectList() || [],
      videoTransitions: qe.project.getVideoTransitionList() || [],
      audioTransitions: qe.project.getAudioTransitionList() || []
    };
  },

  'effects.manage': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var trackType = params.trackType || 'video';
    var trackIndex = Number(params.trackIndex || 0);
    var clipIndex = Number(params.clipIndex || 0);
    var action = params.action || 'add';
    if (action === 'add') {
      var res = pproFindOrAddEffect(seq, trackType, trackIndex, clipIndex, params.effectName);
      return {
        added: res.added,
        componentName: res.component ? res.component.displayName : params.effectName
      };
    }
    if (action === 'inspect') {
      var clip = pproGetClip(seq, trackType, trackIndex, clipIndex);
      return pproSerializeClip(clip, clipIndex, true);
    }
    throw new Error('Unsupported effects.manage action: ' + action);
  },

  'parameters.keyframes': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var clip = pproGetClip(seq, params.trackType || 'video', Number(params.trackIndex || 0), Number(params.clipIndex || 0));
    var applied = pproApplyKeyframesToClip(
      clip,
      params.componentName || 'Motion',
      params.propertyName || '',
      params.keyframes || [],
      params.value,
      params.timeMode || 'clip_relative'
    );
    return {
      property: applied.property,
      value: params.value,
      keyframed: Boolean(params.keyframes && params.keyframes.length > 0),
      keyframesSet: applied.keyframesSet,
      timeMode: params.timeMode || 'clip_relative'
    };
  },

  'effects.batchAutoZoom': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var trackIndex = Number(params.trackIndex || 0);
    if (trackIndex < 0 || trackIndex >= seq.videoTracks.numTracks) {
      throw new Error('Video track index out of range: ' + trackIndex);
    }
    var track = seq.videoTracks[trackIndex];
    var pattern = params.pattern || 'punch_in_out';
    var intervalSec = Number(params.intervalSec || 8);
    var zoomDur = Number(params.zoomDurationSec || 0.35);
    var holdDur = Number(params.holdDurationSec || 1.2);
    var minClipDur = Number(params.minClipDurationSec || 2.0);
    var preserveScale = params.preserveClipScale !== false;
    var paramBase = Number(params.baseScale || 100);
    var paramTarget = Number(params.targetScale || 115);
    var triggers = params.triggerTimesSec || [];
    var clipsProcessed = 0;
    var keyframesAdded = 0;

    for (var ci = 0; ci < track.clips.numItems; ci++) {
      var clip = track.clips[ci];
      var cStart = clip.start ? clip.start.seconds : 0;
      var cEnd = clip.end ? clip.end.seconds : cStart;
      var cDur = cEnd - cStart;
      if (cDur < minClipDur) continue;

      var motionComp = pproFindComponent(clip, 'Motion');
      if (!motionComp) continue;
      var scaleProp = pproFindProperty(motionComp, 'Scale');
      if (!scaleProp) continue;

      var curScale = Number(scaleProp.getValue());
      if (isNaN(curScale) || curScale <= 0) curScale = paramBase;
      var cBase = preserveScale ? curScale : paramBase;
      var cTarget;
      if (preserveScale && params.boostPct !== undefined) {
        cTarget = Math.round((cBase * (1 + Number(params.boostPct) / 100)) * 100) / 100;
      } else if (preserveScale) {
        cTarget = Math.round((cBase * (paramTarget / (paramBase > 0 ? paramBase : 100))) * 100) / 100;
      } else {
        cTarget = paramTarget;
      }

      if (pattern === 'alternating_cuts' && track.clips.numItems >= 2) {
        var staticScale = (ci % 2 === 1) ? cTarget : cBase;
        pproApplyKeyframesToClip(clip, 'Motion', 'Scale', [], staticScale, 'clip_relative');
        clipsProcessed++;
        continue;
      }

      var kfs = [];
      if (pattern === 'alternating_cuts') {
        var useTarget = false;
        if (triggers.length > 0) {
          for (var ti = 0; ti < triggers.length; ti++) {
            var trSeq = Number(triggers[ti]);
            if (trSeq >= cStart && trSeq <= cEnd - 0.2) {
              useTarget = !useTarget;
              kfs.push({ timeSec: trSeq - cStart, value: useTarget ? cTarget : cBase, interpolation: 'hold' });
            }
          }
        } else {
          for (var lt = 0; lt < cDur - 0.5; lt += intervalSec) {
            kfs.push({ timeSec: lt, value: useTarget ? cTarget : cBase, interpolation: 'hold' });
            useTarget = !useTarget;
          }
        }
      } else if (pattern === 'slow_push') {
        var startScale = (ci % 2 === 1) ? cTarget : cBase;
        var endScale = (ci % 2 === 1) ? cBase : cTarget;
        kfs.push({ timeSec: 0, value: startScale, interpolation: 'linear' });
        kfs.push({ timeSec: Math.max(0.2, cDur - 0.05), value: endScale, interpolation: 'linear' });
      } else {
        // Default: punch_in_out aligned with triggers or periodic intervals
        var windowSpan = zoomDur * 2 + holdDur;
        var localTriggers = [];
        if (triggers.length > 0) {
          for (var tj = 0; tj < triggers.length; tj++) {
            var tsVal = Number(triggers[tj]);
            if (tsVal >= cStart && tsVal <= cEnd) {
              localTriggers.push(tsVal - cStart);
            }
          }
        }
        if (localTriggers.length === 0) {
          for (var stepT = 0.5; stepT + windowSpan < cDur - 0.1; stepT += intervalSec) {
            localTriggers.push(stepT);
          }
        }
        for (var k = 0; k < localTriggers.length; k++) {
          var t0 = localTriggers[k];
          if (t0 + windowSpan > cDur - 0.05) continue;
          kfs.push({ timeSec: t0, value: cBase, interpolation: 'ease_out' });
          kfs.push({ timeSec: t0 + zoomDur, value: cTarget, interpolation: 'ease_in_out' });
          kfs.push({ timeSec: t0 + zoomDur + holdDur, value: cTarget, interpolation: 'ease_in' });
          kfs.push({ timeSec: t0 + windowSpan, value: cBase, interpolation: 'ease_out' });
        }
      }

      if (kfs.length > 0) {
        var resK = pproApplyKeyframesToClip(clip, 'Motion', 'Scale', kfs, undefined, 'clip_relative');
        keyframesAdded += resK.keyframesSet;
        clipsProcessed++;
      }
    }

    return {
      trackIndex: trackIndex,
      pattern: pattern,
      clipsProcessed: clipsProcessed,
      keyframesAdded: keyframesAdded
    };
  },

  'timeline.insertBrollBatch': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var vTrackIdx = Number(params.videoTrackIndex !== undefined ? params.videoTrackIndex : 1);
    if (vTrackIdx < 0 || vTrackIdx >= seq.videoTracks.numTracks) {
      throw new Error('Video track index out of range for B-Roll: ' + vTrackIdx);
    }
    var targetBinName = String(params.targetBin || '03_BROLL');
    var targetBin = pproFindOrCreateBin(app.project.rootItem, targetBinName);
    var vTrack = seq.videoTracks[vTrackIdx];
    var placements = params.placements || [];
    var scaleToFill = params.scaleToFill !== false;
    var crossDissolveFrames = Number(params.crossDissolveFrames !== undefined ? params.crossDissolveFrames : 6);
    var dissolveTrans = crossDissolveFrames > 0
      ? pproFindVideoTransition(['Cross Dissolve', 'Dissolução cruzada', 'Disolución cruzada'])
      : null;

    var savedLocks = pproSaveAndLockAudioTracks(seq);
    var placedSummaries = [];
    var skippedCount = 0;

    try {
      for (var i = 0; i < placements.length; i++) {
        var pl = placements[i];
        var fp = String(pl.filePath || '');
        if (!fp) { skippedCount++; continue; }

        var baseName = fp.replace(/^.*[\\\/]/, '');
        var item = pproFindProjectItem(targetBin, baseName, null) || pproFindProjectItem(app.project.rootItem, baseName, null);
        if (!item) {
          app.project.importFiles([fp], true, targetBin, false);
          item = pproFindProjectItem(targetBin, baseName, null) || pproFindProjectItem(app.project.rootItem, baseName, null);
        }
        if (!item) { skippedCount++; continue; }

        var startSec = Number(pl.timeSec || 0);
        vTrack.overwriteClip(item, pproSecondsToTime(startSec));

        // Locate newly placed clip on vTrack around startSec
        var placedClip = null;
        var placedIdx = -1;
        for (var ci = 0; ci < vTrack.clips.numItems; ci++) {
          var cand = vTrack.clips[ci];
          if (Math.abs(cand.start.seconds - startSec) <= 0.08) {
            placedClip = cand;
            placedIdx = ci;
            break;
          }
        }

        if (placedClip) {
          var targetDur = Number(pl.durationSec || 0);
          var actualDur = placedClip.end.seconds - placedClip.start.seconds;
          if (targetDur > 0 && actualDur > targetDur + 0.04) {
            try { placedClip.end = pproSecondsToTime(startSec + targetDur); } catch (eTrim) {}
          }

          if (scaleToFill && pl.sourceWidth > 0 && pl.sourceHeight > 0) {
            var fillScale = Math.max(
              seq.frameSizeHorizontal / Number(pl.sourceWidth),
              seq.frameSizeVertical / Number(pl.sourceHeight)
            ) * 100;
            try {
              pproApplyKeyframesToClip(placedClip, 'Motion', 'Scale', [], Math.round(fillScale * 100) / 100, 'clip_relative');
            } catch (eScale) {}
          }

          if (dissolveTrans && crossDissolveFrames > 0 && placedIdx >= 0 && pproEnsureQE()) {
            try {
              var qeTrack = qe.project.getActiveSequence().getVideoTrackAt(vTrackIdx);
              var qeItem = qeTrack.getItemAt(placedIdx);
              qeItem.addTransition(dissolveTrans, true, String(crossDissolveFrames));
              qeItem.addTransition(dissolveTrans, false, String(crossDissolveFrames));
            } catch (eDiss) {}
          }
        }

        placedSummaries.push({
          fileName: item.name,
          timeSec: startSec,
          durationSec: pl.durationSec,
          clipIndex: placedIdx
        });
      }
    } finally {
      pproRestoreAudioTrackLocks(seq, savedLocks);
    }

    return {
      videoTrackIndex: vTrackIdx,
      targetBin: targetBinName,
      placedCount: placedSummaries.length,
      skippedCount: skippedCount,
      placements: placedSummaries
    };
  },

  'timeline.applyReframe': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var trackIndex = Number(params.trackIndex || 0);
    if (trackIndex < 0 || trackIndex >= seq.videoTracks.numTracks) {
      throw new Error('Video track index out of range: ' + trackIndex);
    }
    var track = seq.videoTracks[trackIndex];
    var applyAll = params.applyToAllClips !== false;
    var resolvedLayout = params.resolvedLayout || 'single';
    var startClip = applyAll ? 0 : Number(params.clipIndex || 0);
    var endClip = applyAll ? track.clips.numItems : Math.min(track.clips.numItems, startClip + 1);
    var clipsUpdated = 0;
    var splitScreenTrackCreated = false;

    if (resolvedLayout === 'split_screen' && params.splitScreen) {
      if (seq.videoTracks.numTracks < 2) {
        throw new Error('Split-screen layout requires at least 2 video tracks (V1 and V2).');
      }
      var splitData = params.splitScreen;
      var topKfs = [];
      for (var tki = 0; tki < splitData.topPanel.keyframes.length; tki++) {
        var tk = splitData.topPanel.keyframes[tki];
        topKfs.push({ timeSec: tk.timeSec, value: tk.positionNormalized, interpolation: tk.interpolation });
      }
      var botKfs = [];
      for (var bki = 0; bki < splitData.bottomPanel.keyframes.length; bki++) {
        var bk = splitData.bottomPanel.keyframes[bki];
        botKfs.push({ timeSec: bk.timeSec, value: bk.positionNormalized, interpolation: bk.interpolation });
      }

      var savedAudioLocks = pproSaveAndLockAudioTracks(seq);
      try {
        var botTrack = seq.videoTracks[1];
        for (var ci = startClip; ci < endClip; ci++) {
          var v1Clip = track.clips[ci];
          pproApplyKeyframesToClip(v1Clip, 'Motion', 'Scale', [], splitData.scalePercent, 'clip_relative');
          pproApplyKeyframesToClip(v1Clip, 'Motion', 'Position', topKfs, undefined, applyAll ? 'sequence' : 'clip_relative');
          if (splitData.topPanel.cropBottomPct > 0) {
            try {
              pproFindOrAddEffect(seq, 'video', trackIndex, ci, 'Crop');
              var refreshedV1 = pproGetClip(seq, 'video', trackIndex, ci);
              pproApplyKeyframesToClip(refreshedV1, 'Crop', 'Bottom', [], splitData.topPanel.cropBottomPct, 'clip_relative');
            } catch (eCrop1) {}
          }

          if (v1Clip.projectItem) {
            botTrack.overwriteClip(v1Clip.projectItem, v1Clip.start);
            var placedBot = null;
            var placedBotIdx = -1;
            for (var bi = 0; bi < botTrack.clips.numItems; bi++) {
              if (Math.abs(botTrack.clips[bi].start.seconds - v1Clip.start.seconds) <= 0.05) {
                placedBot = botTrack.clips[bi];
                placedBotIdx = bi;
                break;
              }
            }
            if (placedBot) {
              try {
                if (v1Clip.inPoint) placedBot.inPoint = v1Clip.inPoint;
                if (v1Clip.outPoint) placedBot.outPoint = v1Clip.outPoint;
                placedBot.end = v1Clip.end;
              } catch (eSync) {}
              pproApplyKeyframesToClip(placedBot, 'Motion', 'Scale', [], splitData.scalePercent, 'clip_relative');
              pproApplyKeyframesToClip(placedBot, 'Motion', 'Position', botKfs, undefined, applyAll ? 'sequence' : 'clip_relative');
              if (splitData.bottomPanel.cropTopPct > 0 && placedBotIdx >= 0) {
                try {
                  pproFindOrAddEffect(seq, 'video', 1, placedBotIdx, 'Crop');
                  var refreshedV2 = pproGetClip(seq, 'video', 1, placedBotIdx);
                  pproApplyKeyframesToClip(refreshedV2, 'Crop', 'Top', [], splitData.bottomPanel.cropTopPct, 'clip_relative');
                } catch (eCrop2) {}
              }
              splitScreenTrackCreated = true;
            }
          }
          clipsUpdated++;
        }
      } finally {
        pproRestoreAudioTrackLocks(seq, savedAudioLocks);
      }

      return {
        resolvedLayout: resolvedLayout,
        clipsUpdated: clipsUpdated,
        splitScreenTrackCreated: splitScreenTrackCreated
      };
    }

    var singleKfs = params.keyframes || [];
    for (var si = startClip; si < endClip; si++) {
      var clip = track.clips[si];
      pproApplyKeyframesToClip(clip, 'Motion', 'Scale', [], params.scalePercent, 'clip_relative');
      if (singleKfs.length > 0) {
        pproApplyKeyframesToClip(clip, 'Motion', 'Position', singleKfs, undefined, applyAll ? 'sequence' : 'clip_relative');
      }
      clipsUpdated++;
    }

    return {
      resolvedLayout: resolvedLayout,
      clipsUpdated: clipsUpdated,
      splitScreenTrackCreated: false
    };
  },

  'transitions.apply': function (params) {
    if (!pproEnsureQE()) throw new Error('QE DOM required for transitions');
    var qeSeq = qe.project.getActiveSequence();
    var trackType = params.trackType || 'video';
    var qeTrack = trackType === 'audio'
      ? qeSeq.getAudioTrackAt(Number(params.trackIndex || 0))
      : qeSeq.getVideoTrackAt(Number(params.trackIndex || 0));
    var qeClip = qeTrack.getItemAt(Number(params.clipIndex || 0));
    var trans = trackType === 'audio'
      ? qe.project.getAudioTransitionByName(params.transitionName || 'Constant Power')
      : qe.project.getVideoTransitionByName(params.transitionName || 'Cross Dissolve');
    if (!trans) throw new Error('Transition not found: ' + params.transitionName);
    var applyStart = params.position === 'start';
    qeClip.addTransition(trans, applyStart, String(params.durationFrames || 15));
    return { transition: params.transitionName, position: params.position || 'end' };
  },

  'mogrt.manage': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var action = params.action || 'import';
    if (action === 'import') {
      var ticks = String(Math.round(Number(params.timeSec || 0) * PPRO_TICKS_PER_SECOND));
      var trackItem = seq.importMGT(
        String(params.mogrtPath),
        ticks,
        Number(params.videoTrackIndex || 1),
        Number(params.audioTrackIndex || 1)
      );
      if (!trackItem) throw new Error('Failed to import MOGRT: ' + params.mogrtPath);
      if (params.properties) {
        var mgtComp = trackItem.getMGTComponent();
        if (mgtComp && mgtComp.properties) {
          for (var p = 0; p < mgtComp.properties.numItems; p++) {
            var prop = mgtComp.properties[p];
            if (params.properties.hasOwnProperty(prop.displayName)) {
              prop.setValue(params.properties[prop.displayName], 1);
            }
          }
        }
      }
      return { imported: true, name: trackItem.name };
    }
    if (action === 'update') {
      var clip = pproGetClip(seq, 'video', Number(params.videoTrackIndex || 0), Number(params.clipIndex || 0));
      var comp = clip.getMGTComponent();
      if (!comp) throw new Error('Clip is not a MOGRT');
      var propsOut = [];
      for (var i = 0; i < comp.properties.numItems; i++) {
        var pr = comp.properties[i];
        if (params.properties && params.properties.hasOwnProperty(pr.displayName)) {
          pr.setValue(params.properties[pr.displayName], 1);
        }
        propsOut.push({ displayName: pr.displayName, value: pr.getValue() });
      }
      return { name: clip.name, properties: propsOut };
    }
    throw new Error('Unknown MOGRT action: ' + action);
  },

  'color.lumetri': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var ensured = pproFindOrAddEffect(
      seq,
      'video',
      Number(params.trackIndex || 0),
      Number(params.clipIndex || 0),
      'Lumetri Color'
    );
    var comp = ensured.component;
    var settings = params.settings || {};
    var keys = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance'];
    var updated = [];
    for (var ki = 0; ki < keys.length; ki++) {
      var key = keys[ki];
      if (settings[key] !== undefined) {
        var prop = pproFindProperty(comp, key);
        if (prop) {
          prop.setValue(Number(settings[key]), 1);
          updated.push(prop.displayName);
        }
      }
    }
    if (settings.lutPath) {
      var lutProp = pproFindProperty(comp, 'lut');
      if (lutProp) {
        try {
          lutProp.setValue(String(settings.lutPath), 1);
          updated.push(lutProp.displayName);
        } catch (eLut) {}
      }
    }
    return { lumetriAdded: ensured.added, updatedProperties: updated };
  },

  'audio.mix': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var clip = pproGetClip(seq, 'audio', Number(params.trackIndex || 0), Number(params.clipIndex || 0));
    var volComp = pproFindComponent(clip, 'Volume');
    if (!volComp) throw new Error('Volume component not found on audio clip');
    var levelProp = pproFindProperty(volComp, 'Level');
    if (!levelProp) throw new Error('Level property not found');

    if (params.gainDb !== undefined && (!params.duckingRanges || params.duckingRanges.length === 0)) {
      if (levelProp.isTimeVarying()) levelProp.setTimeVarying(false);
      levelProp.setValue(pproDbToPremiereLevel(params.gainDb), 1);
      return { gainDb: params.gainDb };
    }
    if (params.duckingRanges && params.duckingRanges.length > 0) {
      var baseLvl = pproDbToPremiereLevel(params.baseDb !== undefined ? params.baseDb : 0);
      var duckLvl = pproDbToPremiereLevel(params.duckDb !== undefined ? params.duckDb : -14);
      var fade = Number(params.fadeSec !== undefined ? params.fadeSec : 0.25);
      var aInSec = (params.timeMode === 'source') ? 0 : (clip.inPoint ? clip.inPoint.seconds : 0);
      if (!levelProp.isTimeVarying()) levelProp.setTimeVarying(true);
      for (var r = 0; r < params.duckingRanges.length; r++) {
        var rng = params.duckingRanges[r];
        var t0 = pproSecondsToTime(aInSec + Math.max(0, rng.startSec - fade));
        var t1 = pproSecondsToTime(aInSec + rng.startSec);
        var t2 = pproSecondsToTime(aInSec + rng.endSec);
        var t3 = pproSecondsToTime(aInSec + rng.endSec + fade);
        levelProp.addKey(t0); levelProp.setValueAtKey(t0, baseLvl, 1);
        levelProp.addKey(t1); levelProp.setValueAtKey(t1, duckLvl, 1);
        levelProp.addKey(t2); levelProp.setValueAtKey(t2, duckLvl, 1);
        levelProp.addKey(t3); levelProp.setValueAtKey(t3, baseLvl, 1);
      }
      return { duckedRanges: params.duckingRanges.length };
    }
    return { ok: true };
  },

  'audio.applyMicroCrossfades': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    if (!pproEnsureQE()) throw new Error('QE DOM required for micro crossfades');
    var trackIndex = Number(params.trackIndex || 0);
    var durFrames = String(Number(params.durationFrames || 3));
    var trans = pproFindAudioTransition(['Constant Power', 'Potência constante', 'Potencia constante']);
    if (!trans) throw new Error('Constant Power audio transition not found');
    var qeSeq = qe.project.getActiveSequence();
    var track = seq.audioTracks[trackIndex];
    var qeTrack = qeSeq.getAudioTrackAt(trackIndex);
    var applied = 0;
    for (var i = 0; i < track.clips.numItems - 1; i++) {
      var cur = track.clips[i];
      var nxt = track.clips[i + 1];
      if (Math.abs(nxt.start.seconds - cur.end.seconds) <= 0.08) {
        try {
          qeTrack.getItemAt(i).addTransition(trans, false, durFrames);
          applied++;
        } catch (eTr) {}
      }
    }
    return { trackIndex: trackIndex, durationFrames: Number(durFrames), crossfadesApplied: applied };
  },

  'audio.voicePolish': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var trackIndex = Number(params.trackIndex || 0);
    var clipIndex = Number(params.clipIndex || 0);
    var candidates = params.effects || [
      ['DeNoise', 'Redução de ruído', 'Reducción de ruido'],
      ['Parametric Equalizer', 'Equalizador paramétrico', 'Ecualizador paramétrico'],
      ['Dynamics', 'Dinâmica', 'Dinámica']
    ];
    var appliedEffects = [];
    var skippedEffects = [];
    if (pproEnsureQE()) {
      var qeSeq = qe.project.getActiveSequence();
      var qeClip = qeSeq.getAudioTrackAt(trackIndex).getItemAt(clipIndex);
      for (var i = 0; i < candidates.length; i++) {
        var group = candidates[i] instanceof Array ? candidates[i] : [candidates[i]];
        var foundEffect = null;
        var chosenName = group[0];
        for (var g = 0; g < group.length; g++) {
          try {
            var ef = qe.project.getAudioEffectByName(group[g]);
            if (ef) { foundEffect = ef; chosenName = group[g]; break; }
          } catch (eFx) {}
        }
        if (foundEffect) {
          try {
            qeClip.addAudioEffect(foundEffect);
            appliedEffects.push(chosenName);
          } catch (eAdd) {
            skippedEffects.push(chosenName);
          }
        } else {
          skippedEffects.push(group[0]);
        }
      }
    }
    if (params.gainDb !== undefined) {
      var clip = pproGetClip(seq, 'audio', trackIndex, clipIndex);
      var volComp = pproFindComponent(clip, 'Volume');
      var levelProp = volComp ? pproFindProperty(volComp, 'Level') : null;
      if (levelProp) {
        if (levelProp.isTimeVarying()) levelProp.setTimeVarying(false);
        levelProp.setValue(pproDbToPremiereLevel(params.gainDb), 1);
      }
    }
    return { appliedEffects: appliedEffects, skippedEffects: skippedEffects, gainDb: params.gainDb };
  },

  'sequence.technicalAudit': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var fps = pproGetSeqFps(seq);
    var frameDur = 1 / fps;
    var minFrames = Number(params.minClipFrames || 3);
    var minDurSec = minFrames * frameDur;
    var gaps = [];
    var flashFrames = [];
    var disabledClips = [];
    var mutedTracks = [];

    function auditTrackSet(tracks, kind) {
      for (var t = 0; t < tracks.numTracks; t++) {
        var tr = tracks[t];
        if (tr.isMuted() && tr.clips.numItems > 0) {
          mutedTracks.push({ trackType: kind, trackIndex: t, name: tr.name });
        }
        for (var c = 0; c < tr.clips.numItems; c++) {
          var clip = tr.clips[c];
          var dur = clip.end.seconds - clip.start.seconds;
          if (dur < minDurSec) {
            flashFrames.push({ trackType: kind, trackIndex: t, clipIndex: c, startSec: clip.start.seconds, durationSec: dur });
          }
          try {
            if (clip.isDisabled()) {
              disabledClips.push({ trackType: kind, trackIndex: t, clipIndex: c, startSec: clip.start.seconds, name: clip.name });
            }
          } catch (eDis) {}
          if (c < tr.clips.numItems - 1) {
            var nxt = tr.clips[c + 1];
            var gap = nxt.start.seconds - clip.end.seconds;
            if (gap > frameDur * 1.1) {
              gaps.push({ trackType: kind, trackIndex: t, startSec: clip.end.seconds, endSec: nxt.start.seconds, durationSec: gap });
            }
          }
        }
      }
    }
    auditTrackSet(seq.videoTracks, 'video');
    auditTrackSet(seq.audioTracks, 'audio');
    return {
      sequenceName: seq.name,
      width: seq.frameSizeHorizontal,
      height: seq.frameSizeVertical,
      fps: fps,
      gapCount: gaps.length,
      flashFrameCount: flashFrames.length,
      disabledClipCount: disabledClips.length,
      mutedTrackCount: mutedTracks.length,
      gaps: gaps,
      flashFrames: flashFrames,
      disabledClips: disabledClips,
      mutedTracks: mutedTracks
    };
  },

  'project.importFcpxml': function (params) {
    if (!app.project) throw new Error('No active project');
    var targetBin = app.project.rootItem;
    if (params.targetBin) {
      targetBin = pproFindOrCreateBin(app.project.rootItem, String(params.targetBin));
    }
    var ok = app.project.importFiles([String(params.xmlPath)], true, targetBin, false);
    return { imported: Boolean(ok), xmlPath: params.xmlPath, targetBin: targetBin.name };
  },

  'export.render': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var workArea = params.workArea !== undefined ? Number(params.workArea) : 1; // 0=entire, 1=inToOut, 2=workArea
    if (params.mode === 'ame') {
      app.encoder.launchEncoder();
      var jobId = app.encoder.encodeSequence(
        seq,
        String(params.outputPath),
        String(params.presetPath),
        workArea,
        Boolean(params.removeUponCompletion ? 1 : 0)
      );
      if (params.startBatch !== false) {
        app.encoder.startBatch();
      }
      return { mode: 'ame', jobId: jobId, outputPath: params.outputPath };
    }
    var ok = seq.exportAsMediaDirect(
      String(params.outputPath),
      String(params.presetPath),
      workArea
    );
    return { mode: 'direct', exported: Boolean(ok), outputPath: params.outputPath };
  },

  'timeline.insertSfxBatch': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var aTrackIdx = Number(params.audioTrackIndex !== undefined ? params.audioTrackIndex : 2);
    if (aTrackIdx < 0 || aTrackIdx >= seq.audioTracks.numTracks) {
      throw new Error('Audio track index out of range for SFX: ' + aTrackIdx);
    }
    var binParts = String(params.targetBin || '02_AUDIO/SFX').split('/');
    var targetBin = app.project.rootItem;
    for (var bp = 0; bp < binParts.length; bp++) {
      if (binParts[bp]) targetBin = pproFindOrCreateBin(targetBin, binParts[bp]);
    }

    var aTrack = seq.audioTracks[aTrackIdx];
    var placements = params.placements || [];
    var gainDb = params.gainDb !== undefined ? Number(params.gainDb) : -18;
    var levelVal = pproDbToPremiereLevel(gainDb);

    // Save lock state of all video and audio tracks, locking everything except aTrackIdx
    var vLocks = [];
    for (var v = 0; v < seq.videoTracks.numTracks; v++) {
      var vt = seq.videoTracks[v];
      vLocks.push(vt.isLocked());
      if (!vt.isLocked()) {
        try { vt.setLocked(1); } catch (eVL) {}
      }
    }
    var aLocks = [];
    for (var a = 0; a < seq.audioTracks.numTracks; a++) {
      var at = seq.audioTracks[a];
      aLocks.push(at.isLocked());
      if (a !== aTrackIdx && !at.isLocked()) {
        try { at.setLocked(1); } catch (eAL) {}
      } else if (a === aTrackIdx && at.isLocked()) {
        try { at.setLocked(0); } catch (eAU) {}
      }
    }

    var placedCount = 0;
    var skippedCount = 0;
    try {
      for (var i = 0; i < placements.length; i++) {
        var pl = placements[i];
        var fp = String(pl.filePath || '');
        if (!fp) { skippedCount++; continue; }
        var baseName = fp.replace(/^.*[\\\/]/, '');
        var item = pproFindProjectItem(targetBin, baseName, null) || pproFindProjectItem(app.project.rootItem, baseName, null);
        if (!item) {
          app.project.importFiles([fp], true, targetBin, false);
          item = pproFindProjectItem(targetBin, baseName, null) || pproFindProjectItem(app.project.rootItem, baseName, null);
        }
        if (!item) { skippedCount++; continue; }

        var startSec = Number(pl.timeSec || 0);
        aTrack.overwriteClip(item, pproSecondsToTime(startSec));

        for (var ci = 0; ci < aTrack.clips.numItems; ci++) {
          var cand = aTrack.clips[ci];
          if (Math.abs(cand.start.seconds - startSec) <= 0.08) {
            try {
              var volComp = pproFindComponent(cand, 'Volume');
              var lvlProp = volComp ? pproFindProperty(volComp, 'Level') : null;
              if (lvlProp) {
                if (lvlProp.isTimeVarying()) lvlProp.setTimeVarying(false);
                lvlProp.setValue(levelVal, 1);
              }
            } catch (eVol) {}
            break;
          }
        }
        placedCount++;
      }
    } finally {
      for (var rv = 0; rv < vLocks.length && rv < seq.videoTracks.numTracks; rv++) {
        try { seq.videoTracks[rv].setLocked(vLocks[rv] ? 1 : 0); } catch (eRV) {}
      }
      for (var ra = 0; ra < aLocks.length && ra < seq.audioTracks.numTracks; ra++) {
        try { seq.audioTracks[ra].setLocked(aLocks[ra] ? 1 : 0); } catch (eRA) {}
      }
    }

    return {
      audioTrackIndex: aTrackIdx,
      placedCount: placedCount,
      skippedCount: skippedCount,
      gainDb: gainDb
    };
  },

  'backups.list': function () {
    if (!app.project) throw new Error('No active project');
    var activeName = app.project.activeSequence ? app.project.activeSequence.name : null;
    var backups = [];
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      var s = app.project.sequences[i];
      var sItem = null;
      try { sItem = s.projectItem || pproFindSequenceProjectItem(app.project.rootItem, s.name); } catch (eS) {}
      var treePath = sItem && sItem.treePath ? String(sItem.treePath) : '';
      if (s.name.indexOf('__BACKUP_') !== -1 || s.name.indexOf('__AI_BACKUP_') !== -1 || treePath.indexOf('Backups') !== -1) {
        backups.push({ name: s.name, sequenceID: s.sequenceID, treePath: treePath });
      }
    }
    backups.sort(function (a, b) {
      if (a.name < b.name) return 1;
      if (a.name > b.name) return -1;
      return 0;
    });
    return { activeSequenceName: activeName, backups: backups };
  },

  'backups.restore': function (params) {
    if (!app.project) throw new Error('No active project');
    var targetName = String(params.backupName || '');
    if (!targetName) throw new Error('backupName is required');
    var found = null;
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      if (app.project.sequences[i].name === targetName) {
        found = app.project.sequences[i];
        break;
      }
    }
    if (!found) throw new Error('Backup sequence not found: ' + targetName);

    var mode = params.mode || 'open';
    if (mode === 'clone_and_open') {
      var existingIds = {};
      for (var si = 0; si < app.project.sequences.numSequences; si++) {
        existingIds[app.project.sequences[si].sequenceID] = true;
      }
      var cloned = found.clone();
      if (!cloned) {
        for (var sj = 0; sj < app.project.sequences.numSequences; sj++) {
          if (!existingIds[app.project.sequences[sj].sequenceID]) {
            cloned = app.project.sequences[sj];
            break;
          }
        }
      }
      if (cloned) {
        var restoredName = targetName + '__RESTORED_' + pproFormatDateTag();
        try { cloned.name = restoredName; } catch (eNm) {}
        app.project.activeSequence = cloned;
        return { restored: true, mode: mode, activeSequenceName: cloned.name };
      }
    }
    app.project.activeSequence = found;
    return { restored: true, mode: 'open', activeSequenceName: found.name };
  },

  'sequence.styleSnapshot': function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var fps = pproGetSeqFps(seq);
    var videoTracks = [];
    var lumKeys = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance'];

    for (var v = 0; v < seq.videoTracks.numTracks; v++) {
      var vt = seq.videoTracks[v];
      if (vt.clips.numItems === 0) continue;
      var vClips = [];
      for (var vc = 0; vc < vt.clips.numItems; vc++) {
        var clip = vt.clips[vc];
        var mediaPath = '';
        try { if (clip.projectItem) mediaPath = clip.projectItem.getMediaPath(); } catch (eMp) {}
        var disabled = false;
        try { disabled = clip.isDisabled(); } catch (eDis) {}

        var scaleVal = null;
        var scaleTV = false;
        var posVal = null;
        var posTV = false;
        var motionComp = pproFindComponent(clip, 'Motion');
        if (motionComp) {
          var sProp = pproFindProperty(motionComp, 'Scale');
          if (sProp) {
            try { scaleVal = Number(sProp.getValue()); } catch (eSV) {}
            try { scaleTV = Boolean(sProp.isTimeVarying()); } catch (eSTV) {}
          }
          var pProp = pproFindProperty(motionComp, 'Position');
          if (pProp) {
            try { posVal = pProp.getValue(); } catch (ePV) {}
            try { posTV = Boolean(pProp.isTimeVarying()); } catch (ePTV) {}
          }
        }

        var lumOut = null;
        var lumComp = pproFindComponent(clip, 'Lumetri Color');
        if (lumComp) {
          lumOut = {};
          for (var lk = 0; lk < lumKeys.length; lk++) {
            var lProp = pproFindProperty(lumComp, lumKeys[lk]);
            if (lProp) {
              try {
                var lv = Number(lProp.getValue());
                if (!isNaN(lv)) lumOut[lumKeys[lk]] = Math.round(lv * 100) / 100;
              } catch (eLV) {}
            }
          }
        }

        vClips.push({
          index: vc,
          name: clip.name,
          startSec: clip.start ? clip.start.seconds : 0,
          endSec: clip.end ? clip.end.seconds : 0,
          durationSec: clip.duration ? clip.duration.seconds : 0,
          inPointSec: clip.inPoint ? clip.inPoint.seconds : 0,
          outPointSec: clip.outPoint ? clip.outPoint.seconds : 0,
          disabled: disabled,
          mediaPath: mediaPath,
          scaleValue: scaleVal,
          scaleTimeVarying: scaleTV,
          positionValue: posVal,
          positionTimeVarying: posTV,
          lumetri: lumOut
        });
      }
      videoTracks.push({ index: v, name: vt.name, clips: vClips });
    }

    var audioTracks = [];
    for (var a = 0; a < seq.audioTracks.numTracks; a++) {
      var at = seq.audioTracks[a];
      if (at.clips.numItems === 0) continue;
      var aClips = [];
      for (var ac = 0; ac < at.clips.numItems; ac++) {
        var aClip = at.clips[ac];
        var aDisabled = false;
        try { aDisabled = aClip.isDisabled(); } catch (eAD) {}
        var lvlLin = null;
        var gainDb = null;
        var lvlTV = false;
        var volComp = pproFindComponent(aClip, 'Volume');
        if (volComp) {
          var lvlProp = pproFindProperty(volComp, 'Level');
          if (lvlProp) {
            try {
              lvlLin = Number(lvlProp.getValue());
              if (!isNaN(lvlLin)) gainDb = pproPremiereLevelToDb(lvlLin);
            } catch (eAV) {}
            try { lvlTV = Boolean(lvlProp.isTimeVarying()); } catch (eATV) {}
          }
        }
        aClips.push({
          index: ac,
          name: aClip.name,
          startSec: aClip.start ? aClip.start.seconds : 0,
          endSec: aClip.end ? aClip.end.seconds : 0,
          durationSec: aClip.duration ? aClip.duration.seconds : 0,
          inPointSec: aClip.inPoint ? aClip.inPoint.seconds : 0,
          outPointSec: aClip.outPoint ? aClip.outPoint.seconds : 0,
          disabled: aDisabled,
          levelLinear: lvlLin,
          gainDb: gainDb,
          levelTimeVarying: lvlTV
        });
      }
      audioTracks.push({ index: a, name: at.name, clips: aClips });
    }

    var markerCount = 0;
    if (seq.markers) {
      var mk = seq.markers.getFirstMarker();
      while (mk) { markerCount++; mk = seq.markers.getNextMarker(mk); }
    }

    return {
      sequenceName: seq.name,
      width: seq.frameSizeHorizontal,
      height: seq.frameSizeVertical,
      fps: fps,
      durationSec: seq.end ? Number(seq.end) / PPRO_TICKS_PER_SECOND : 0,
      markerCount: markerCount,
      videoTracks: videoTracks,
      audioTracks: audioTracks
    };
  }
};

function PPRO_STUDIO_DISPATCH(jsonPayloadStr) {
  try {
    var req = PPRO_JSON.parse(jsonPayloadStr);
    var handler = PPRO_HANDLERS[req.method];
    if (!handler) {
      return pproErr('CAPABILITY_UNAVAILABLE', 'Unknown CEP method: ' + req.method);
    }
    var result = handler(req.params || {});
    return pproOk(result);
  } catch (e) {
    return pproErr('EXECUTION_ERROR', e && e.message ? e.message : String(e));
  }
}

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
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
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

function pproEnsureActiveSequence(seq) {
  if (!seq) return;
  try {
    if (!app.project.activeSequence || app.project.activeSequence.sequenceID !== seq.sequenceID) {
      app.project.activeSequence = seq;
    }
  } catch (eAct) {}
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
  pproEnsureActiveSequence(seq);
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

var PPRO_HANDLERS = {};

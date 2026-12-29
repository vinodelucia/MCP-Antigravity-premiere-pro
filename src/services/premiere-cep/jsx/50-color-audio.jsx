PPRO_HANDLERS['color.lumetri'] = function (params) {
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
  };

PPRO_HANDLERS['audio.mix'] = function (params) {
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
  };

PPRO_HANDLERS['audio.applyMicroCrossfades'] = function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    if (!pproEnsureQE()) throw new Error('QE DOM required for micro crossfades');
    pproEnsureActiveSequence(seq);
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
  };

PPRO_HANDLERS['audio.voicePolish'] = function (params) {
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
      pproEnsureActiveSequence(seq);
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
  };

PPRO_HANDLERS['export.render'] = function (params) {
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
  };

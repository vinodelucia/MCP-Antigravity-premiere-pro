PPRO_HANDLERS['effects.listAvailable'] = function () {
    if (!pproEnsureQE()) throw new Error('QE DOM unavailable');
    return {
      videoEffects: qe.project.getVideoEffectList() || [],
      audioEffects: qe.project.getAudioEffectList() || [],
      videoTransitions: qe.project.getVideoTransitionList() || [],
      audioTransitions: qe.project.getAudioTransitionList() || []
    };
  };

PPRO_HANDLERS['effects.manage'] = function (params) {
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
  };

PPRO_HANDLERS['parameters.keyframes'] = function (params) {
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
  };

PPRO_HANDLERS['effects.batchAutoZoom'] = function (params) {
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
  };

PPRO_HANDLERS['transitions.apply'] = function (params) {
    if (!pproEnsureQE()) throw new Error('QE DOM required for transitions');
    if (params.sequenceName) {
      var targetSeq = pproGetActiveSequence(params.sequenceName);
      pproEnsureActiveSequence(targetSeq);
    }
    var qeSeq = qe.project.getActiveSequence();
    var trackType = params.trackType || 'video';
    var qeTrack = trackType === 'audio'
      ? qeSeq.getAudioTrackAt(Number(params.trackIndex || 0))
      : qeSeq.getVideoTrackAt(Number(params.trackIndex || 0));
    var qeClip = qeTrack.getItemAt(Number(params.clipIndex || 0));
    var reqName = String(params.transitionName || (trackType === 'audio' ? 'Constant Power' : 'Cross Dissolve'));
    var lowerReq = reqName.toLowerCase();
    var trans = null;
    if (trackType === 'audio') {
      if (lowerReq === 'constant power' || lowerReq === 'potência constante' || lowerReq === 'potencia constante') {
        trans = pproFindAudioTransition(['Constant Power', 'Potência constante', 'Potencia constante']);
      } else if (lowerReq === 'constant gain' || lowerReq === 'ganho constante' || lowerReq === 'ganancia constante') {
        trans = pproFindAudioTransition(['Constant Gain', 'Ganho constante', 'Ganancia constante']);
      } else if (lowerReq === 'exponential fade' || lowerReq === 'esmaecimento exponencial') {
        trans = pproFindAudioTransition(['Exponential Fade', 'Esmaecimento exponencial']);
      }
      if (!trans) trans = qe.project.getAudioTransitionByName(reqName);
    } else {
      if (lowerReq === 'cross dissolve' || lowerReq === 'dissolução cruzada' || lowerReq === 'disolución cruzada') {
        trans = pproFindVideoTransition(['Cross Dissolve', 'Dissolução cruzada', 'Disolución cruzada']);
      } else if (lowerReq === 'dip to black' || lowerReq === 'imersão no preto' || lowerReq === 'fundido a negro') {
        trans = pproFindVideoTransition(['Dip to Black', 'Imersão no preto', 'Fundido a negro']);
      }
      if (!trans) trans = qe.project.getVideoTransitionByName(reqName);
    }
    if (!trans) throw new Error('Transition not found: ' + reqName);
    var applyStart = params.position === 'start';
    qeClip.addTransition(trans, applyStart, String(params.durationFrames || 15));
    return { transition: reqName, position: params.position || 'end' };
  };

PPRO_HANDLERS['mogrt.manage'] = function (params) {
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
      var wantedText = null;
      if (params.properties) {
        if (params.properties.hasOwnProperty('textEditValue')) wantedText = String(params.properties.textEditValue);
        else if (params.properties.hasOwnProperty('text')) wantedText = String(params.properties.text);
      }
      for (var i = 0; i < comp.properties.numItems; i++) {
        var pr = comp.properties[i];
        var curVal = '';
        try { curVal = pr.getValue(); } catch (eVal) { curVal = ''; }
        var isCapsuleJson = (typeof curVal === 'string' && curVal.indexOf('textEditValue') !== -1);
        if (wantedText !== null && isCapsuleJson) {
          try {
            var parsed = PPRO_JSON.parse(curVal);
            parsed.textEditValue = wantedText;
            if (parsed.fontTextRunLength instanceof Array) {
              parsed.fontTextRunLength = [wantedText.length];
            }
            pr.setValue(PPRO_JSON.stringify(parsed), 1);
            curVal = pr.getValue();
          } catch (eCap) {}
        } else if (params.properties && pr.displayName !== '' && params.properties.hasOwnProperty(pr.displayName)) {
          pr.setValue(params.properties[pr.displayName], 1);
          curVal = pr.getValue();
        } else if (params.properties && pr.displayName === '' && isCapsuleJson && params.properties.hasOwnProperty('')) {
          pr.setValue(params.properties[''], 1);
          curVal = pr.getValue();
        }
        propsOut.push({ displayName: pr.displayName, value: curVal });
      }
      return { name: clip.name, properties: propsOut };
    }
    throw new Error('Unknown MOGRT action: ' + action);
  };

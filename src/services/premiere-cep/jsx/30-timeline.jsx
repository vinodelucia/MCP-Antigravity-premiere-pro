PPRO_HANDLERS['timeline.insertMedia'] = function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var item = pproFindProjectItem(app.project.rootItem, params.itemName, params.nodeId);
    if (!item && params.filePath) {
      app.project.importFiles([params.filePath], true, app.project.rootItem, false);
      var baseName = String(params.filePath).replace(/^.*[\\\/]/, '');
      item = pproFindProjectItem(app.project.rootItem, baseName, null);
    }
    if (!item) throw new Error('Media item not found for insertion');
    var t = pproSecondsToTime(params.timeSec || 0);
    var isAudioOnly = params.trackType === 'audio';
    if (!isAudioOnly && params.trackType !== 'video') {
      var nm = String(item.name || params.filePath || '').toLowerCase();
      if (/\.(wav|mp3|aac|flac|m4a|ogg|aif|aiff)$/.test(nm)) {
        isAudioOnly = true;
      }
    }
    if (isAudioOnly) {
      var aTrackIdx = Number(params.audioTrackIndex !== undefined ? params.audioTrackIndex : 0);
      if (aTrackIdx < 0 || aTrackIdx >= seq.audioTracks.numTracks) {
        throw new Error('Audio track index out of range: ' + aTrackIdx);
      }
      var aTrack = seq.audioTracks[aTrackIdx];
      if (params.overwrite !== false) {
        aTrack.overwriteClip(item, t);
      } else {
        aTrack.insertClip(item, t);
      }
      return { inserted: item.name, timeSec: Number(params.timeSec || 0), trackType: 'audio', audioTrackIndex: aTrackIdx };
    }
    var vTrackIdx = Number(params.videoTrackIndex !== undefined ? params.videoTrackIndex : 0);
    if (vTrackIdx < 0 || vTrackIdx >= seq.videoTracks.numTracks) {
      throw new Error('Video track index out of range: ' + vTrackIdx);
    }
    var track = seq.videoTracks[vTrackIdx];
    if (params.overwrite) {
      track.overwriteClip(item, t);
    } else {
      track.insertClip(item, t);
    }
    return { inserted: item.name, timeSec: Number(params.timeSec || 0), trackType: 'video', videoTrackIndex: vTrackIdx };
  };

PPRO_HANDLERS['timeline.editClips'] = function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var fps = pproGetSeqFps(seq);
    var ops = params.operations || [];
    var applied = [];

    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.action === 'razor') {
        if (!pproEnsureQE()) throw new Error('QE DOM required for razor');
        pproEnsureActiveSequence(seq);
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
        var moveDelta = Number(op.deltaSec || 0);
        try {
          clipM.move(pproSecondsToTime(moveDelta));
        } catch (eMoveTime) {
          clipM.move(moveDelta);
        }
        applied.push({ action: 'move', deltaSec: moveDelta });
      } else if (op.action === 'enable') {
        var clipE = pproGetClip(seq, op.trackType || 'video', op.trackIndex || 0, op.clipIndex || 0);
        clipE.setDisabled(!Boolean(op.enabled));
        applied.push({ action: 'enable', enabled: Boolean(op.enabled) });
      } else if (op.action === 'speed') {
        if (!pproEnsureQE()) throw new Error('QE DOM required for speed change');
        pproEnsureActiveSequence(seq);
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
        pproEnsureActiveSequence(seq);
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
  };

PPRO_HANDLERS['timeline.manageMarkers'] = function (params) {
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
  };

PPRO_HANDLERS['timeline.manageTracks'] = function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var addV = Number(params.addVideoTracks || 0);
    var addA = Number(params.addAudioTracks || 0);
    if (addV > 0 || addA > 0) {
      if (!pproEnsureQE()) throw new Error('QE DOM required to add tracks');
      pproEnsureActiveSequence(seq);
      var qeSeqT = qe.project.getActiveSequence();
      if (typeof qeSeqT.addTracks !== 'function') {
        throw new Error('qeSeq.addTracks unavailable in this Premiere build');
      }
      var vPos = seq.videoTracks.numTracks;
      var aPos = seq.audioTracks.numTracks;
      qeSeqT.addTracks(addV, vPos, addA, 1, aPos, 0, 0);
      return {
        addedVideoTracks: addV,
        addedAudioTracks: addA,
        numVideoTracks: seq.videoTracks.numTracks,
        numAudioTracks: seq.audioTracks.numTracks
      };
    }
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
  };

PPRO_HANDLERS['timeline.insertBrollBatch'] = function (params) {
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
  };

PPRO_HANDLERS['timeline.applyReframe'] = function (params) {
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
  };

PPRO_HANDLERS['timeline.insertSfxBatch'] = function (params) {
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
  };

PPRO_HANDLERS['sequence.inspect'] = function (params) {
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
  };

PPRO_HANDLERS['sequence.createOrClone'] = function (params) {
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
      if (!cloned || typeof cloned !== 'object' || !cloned.sequenceID) {
        cloned = null;
        for (var sj = 0; sj < app.project.sequences.numSequences; sj++) {
          var cand = app.project.sequences[sj];
          if (!existingIds[cand.sequenceID]) {
            cloned = cand;
            break;
          }
        }
      }
      if (cloned && cloned.name !== undefined) {
        try { cloned.name = newName; } catch (eNm1) {}
      }
      var seqItem = null;
      if (cloned) {
        try {
          seqItem = cloned.projectItem || pproFindSequenceProjectItem(app.project.rootItem, cloned.name) || pproFindSequenceProjectItem(app.project.rootItem, newName);
          if (seqItem && seqItem.name !== newName) {
            try { seqItem.name = newName; } catch (eNm2) {}
          }
        } catch (eFindItem) {}
      }
      var targetBinName = params.targetBin || (params.isBackup ? 'Backups' : '');
      var movedToBin = '';
      if (targetBinName && cloned) {
        try {
          var backupBin = pproFindOrCreateBin(app.project.rootItem, String(targetBinName));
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
          if (cloned.frameSizeHorizontal !== Number(params.width) || cloned.frameSizeVertical !== Number(params.height)) {
            var s2 = cloned.getSettings();
            s2.editingMode = '795454d9-d3c2-429d-9474-923ab13b7018';
            s2.videoFrameWidth = Number(params.width);
            s2.videoFrameHeight = Number(params.height);
            cloned.setSettings(s2);
          }
        } catch (e) {}
      }
      if (params.activate === false) {
        app.project.activeSequence = src;
      } else if (cloned && typeof cloned === 'object' && cloned.sequenceID) {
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
  };

PPRO_HANDLERS['sequence.setPlayhead'] = function (params) {
    var seq = pproGetActiveSequence(params.sequenceName);
    var ticks = String(Math.round(Number(params.timeSec || 0) * PPRO_TICKS_PER_SECOND));
    seq.setPlayerPosition(ticks);
    return { playheadSec: Number(params.timeSec || 0) };
  };

PPRO_HANDLERS['sequence.technicalAudit'] = function (params) {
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
  };

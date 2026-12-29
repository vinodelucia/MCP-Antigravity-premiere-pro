PPRO_HANDLERS['backups.list'] = function () {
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
  };

PPRO_HANDLERS['backups.restore'] = function (params) {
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
      if (!cloned || typeof cloned !== 'object' || !cloned.sequenceID) {
        cloned = null;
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
  };

PPRO_HANDLERS['sequence.styleSnapshot'] = function (params) {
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
  };

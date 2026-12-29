import fs from 'node:fs';
import { z } from 'zod';
import {
  KeyframePointSchema,
  LumetriSettingsSchema,
  TimeRangeSchema,
  type KeyframePoint
} from '../../contracts/tools.js';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerMediaFxTools(registry: ToolRegistry): void {
  // 13. clip_effects
  registry.register({
    name: 'clip_effects',
    description:
      'Effects, transitions & MOGRTs hub: "list_available" lists installed Premiere effects/transitions; "inspect"/"add" reads or adds clip effects; "apply_transition" adds video/audio transitions; "mogrt_import"/"mogrt_update" manages Essential Graphics .mogrt templates.',
    profile: 'core',
    inputSchema: z.object({
      action: z
        .enum(['list_available', 'inspect', 'add', 'apply_transition', 'mogrt_import', 'mogrt_update'])
        .default('inspect'),
      sequenceName: z.string().optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      effectName: z.string().optional(),
      transitionName: z.string().default('Cross Dissolve'),
      position: z.enum(['start', 'end']).default('end'),
      durationFrames: z.number().int().min(1).max(300).default(15),
      mogrtPath: z.string().optional(),
      timeSec: z.number().min(0).default(0),
      videoTrackIndex: z.number().int().min(0).default(1),
      audioTrackIndex: z.number().int().min(0).default(1),
      properties: z.record(z.unknown()).optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list_available') {
        const res = await ctx.hub.call('effects.listAvailable', {}, { requiredCapability: 'effects.read' });
        return jsonResponse(res, !res.ok);
      }
      if (args.action === 'inspect') {
        const res = await ctx.hub.call(
          'effects.manage',
          {
            sequenceName: args.sequenceName,
            action: 'inspect',
            trackType: args.trackType,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex
          },
          { requiredCapability: 'effects.read' }
        );
        return jsonResponse(res, !res.ok);
      }
      if (args.action === 'add') {
        const res = await ctx.safety.mutate(
          'effects.manage',
          {
            sequenceName: args.sequenceName,
            action: 'add',
            trackType: args.trackType,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            effectName: args.effectName
          },
          { requiredCapability: 'effects.write' }
        );
        return jsonResponse(res, res.status === 'failed');
      }
      if (args.action === 'apply_transition') {
        const res = await ctx.safety.mutate(
          'transitions.apply',
          {
            sequenceName: args.sequenceName,
            trackType: args.trackType,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            transitionName: args.transitionName,
            position: args.position,
            durationFrames: args.durationFrames
          },
          { requiredCapability: 'transitions.write' }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      // mogrt_import | mogrt_update
      const res = await ctx.safety.mutate(
        'mogrt.manage',
        {
          sequenceName: args.sequenceName,
          action: args.action === 'mogrt_update' ? 'update' : 'import',
          mogrtPath: args.mogrtPath,
          timeSec: args.timeSec,
          videoTrackIndex: args.videoTrackIndex,
          audioTrackIndex: args.audioTrackIndex,
          clipIndex: args.clipIndex,
          properties: args.properties
        },
        { requiredCapability: 'mogrt.write' }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 14. clip_motion
  registry.register({
    name: 'clip_motion',
    description:
      'Motion, Keyframes & AutoZoom: action="parameters_keyframes" sets static values or keyframe curves on any clip component property; action="auto_zoom" applies single or sequence_rhythmic talking-head zooms with optional AutoSFX on A3.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['parameters_keyframes', 'auto_zoom']).default('auto_zoom'),
      sequenceName: z.string().optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      componentName: z.string().default('Motion'),
      propertyName: z.string().optional(),
      value: z.union([z.number(), z.array(z.number()), z.boolean(), z.string()]).optional(),
      keyframes: z.array(KeyframePointSchema).optional(),
      timeMode: z.enum(['clip_relative', 'sequence', 'source']).default('clip_relative'),
      mode: z.enum(['single', 'sequence_rhythmic']).default('single'),
      pattern: z.enum(['punch_in_out', 'alternating_cuts', 'slow_push']).default('punch_in_out'),
      startTimeSec: z.number().min(0).default(0),
      baseScale: z.number().min(10).max(500).default(100),
      targetScale: z.number().min(10).max(500).default(115),
      boostPct: z.number().min(2).max(50).optional(),
      preserveClipScale: z.boolean().default(true),
      intervalSec: z.number().min(2).max(60).default(8),
      minClipDurationSec: z.number().min(0.5).max(30).default(2.0),
      zoomDurationSec: z.number().min(0.05).max(10).default(0.35),
      holdDurationSec: z.number().min(0).max(30).default(1.2),
      returnToBase: z.boolean().default(true),
      transcriptPath: z.string().optional(),
      brandKitId: z.string().optional(),
      autoSfx: z.boolean().default(false),
      sfxType: z.enum(['whoosh', 'pop', 'subtle_click', 'riser']).default('whoosh'),
      sfxDirs: z.array(z.string()).optional(),
      sfxGainDb: z.number().min(-48).max(6).optional(),
      sfxAudioTrackIndex: z.number().int().min(1).default(2),
      autoBackup: z.boolean().default(false),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'parameters_keyframes') {
        if (!args.propertyName) {
          return jsonResponse({ error: 'propertyName is required when action="parameters_keyframes".' }, true);
        }
        const res = await ctx.safety.mutate(
          'parameters.keyframes',
          {
            sequenceName: args.sequenceName,
            trackType: args.trackType,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            componentName: args.componentName,
            propertyName: args.propertyName,
            value: args.value,
            keyframes: args.keyframes,
            timeMode: args.timeMode
          },
          {
            sequenceName: args.sequenceName,
            autoBackup: args.autoBackup,
            dryRun: args.dryRun,
            requiredCapability: 'keyframes.write'
          }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      // action === 'auto_zoom'
      const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
      const effPattern = args.pattern ?? kit?.editingDefaults?.autoZoomPattern ?? 'punch_in_out';
      const effInterval = args.intervalSec ?? kit?.editingDefaults?.autoZoomIntervalSec ?? 8;
      const effSfxDirs = [...(args.sfxDirs ?? []), ...(kit?.editingDefaults?.sfxDirs ?? [])];
      const effSfxGain = args.sfxGainDb ?? kit?.editingDefaults?.sfxGainDb ?? -18;

      if (args.mode === 'sequence_rhythmic') {
        ctx.hub.emitProgress('AutoZoom', `Aplicando ${effPattern} na trilha V${args.trackIndex + 1}...`, 25);
        const triggerTimesSec: number[] = [];
        if (args.transcriptPath && fs.existsSync(args.transcriptPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(args.transcriptPath, 'utf8')) as {
              segments?: Array<{ startSec: number; endSec: number }>;
            };
            let nextTrigger = 1.0;
            for (const seg of parsed.segments ?? []) {
              if (seg.startSec >= nextTrigger) {
                triggerTimesSec.push(Number(seg.startSec.toFixed(3)));
                nextTrigger = seg.startSec + effInterval;
              }
            }
          } catch {
            // Fall back to regular interval triggers in ExtendScript
          }
        }

        const res = await ctx.safety.mutate(
          'effects.batchAutoZoom',
          {
            sequenceName: args.sequenceName,
            trackIndex: args.trackIndex,
            pattern: effPattern,
            baseScale: args.baseScale,
            targetScale: args.targetScale,
            boostPct: args.boostPct ?? kit?.editingDefaults?.autoZoomBoostPct,
            preserveClipScale: args.preserveClipScale,
            intervalSec: effInterval,
            zoomDurationSec: args.zoomDurationSec,
            holdDurationSec: args.holdDurationSec,
            minClipDurationSec: args.minClipDurationSec,
            triggerTimesSec
          },
          {
            sequenceName: args.sequenceName,
            autoBackup: args.autoBackup,
            dryRun: args.dryRun,
            dryRunSummary: `Would apply sequence_rhythmic AutoZoom (${effPattern}, every ~${effInterval}s) on track V${args.trackIndex + 1}.`,
            requiredCapability: 'keyframes.write'
          }
        );

        let sfxMutation = null;
        if (args.autoSfx && !args.dryRun && res.status !== 'failed') {
          let times = triggerTimesSec;
          if (times.length === 0) {
            try {
              const seqRes = await ctx.hub.call(
                'sequence.inspect',
                { sequenceName: args.sequenceName, includeComponents: false },
                { requiredCapability: 'sequence.read', timeoutMs: 3000 }
              );
              const d = seqRes.data as
                | { videoTracks?: Array<{ index: number; clips?: Array<{ startSec: number; endSec: number }> }> }
                | undefined;
              const vClips = d?.videoTracks?.find((t) => t.index === args.trackIndex)?.clips ?? [];
              const generated: number[] = [];
              for (const cl of vClips) {
                for (let t = cl.startSec + 0.5; t < cl.endSec - 0.5; t += effInterval) {
                  generated.push(Number(t.toFixed(3)));
                }
              }
              times = generated;
            } catch {
              times = [];
            }
          }
          if (times.length > 0) {
            const sfx = await ctx.media.call<{ filePath: string }>('media.resolve_sfx', {
              sfxType: args.sfxType,
              sfxDirs: effSfxDirs
            });
            sfxMutation = await ctx.safety.mutate(
              'timeline.insertSfxBatch',
              {
                sequenceName: args.sequenceName,
                audioTrackIndex: args.sfxAudioTrackIndex,
                gainDb: effSfxGain,
                placements: times.slice(0, 40).map((t) => ({ filePath: sfx.filePath, timeSec: t }))
              },
              { requiredCapability: 'sequence.edit' }
            );
          }
        }
        ctx.hub.emitProgress('AutoZoom', 'AutoZoom concluído', 100, false);
        return jsonResponse(sfxMutation ? { zoomMutation: res, sfxMutation } : res, res.status === 'failed');
      }

      const t0 = args.startTimeSec;
      const t1 = t0 + args.zoomDurationSec;
      const keyframes: KeyframePoint[] = [
        { timeSec: t0, value: args.baseScale, interpolation: 'ease_out' },
        { timeSec: t1, value: args.targetScale, interpolation: 'ease_in_out' }
      ];
      if (args.returnToBase) {
        const t2 = t1 + args.holdDurationSec;
        const t3 = t2 + args.zoomDurationSec;
        keyframes.push(
          { timeSec: t2, value: args.targetScale, interpolation: 'ease_in' },
          { timeSec: t3, value: args.baseScale, interpolation: 'ease_out' }
        );
      }

      const res = await ctx.safety.mutate(
        'parameters.keyframes',
        {
          sequenceName: args.sequenceName,
          trackType: 'video',
          trackIndex: args.trackIndex,
          clipIndex: args.clipIndex,
          componentName: 'Motion',
          propertyName: 'Scale',
          keyframes
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          requiredCapability: 'keyframes.write',
          verifySummary: `Applied AutoZoom (${args.baseScale}% -> ${args.targetScale}%) with ${keyframes.length} eased keyframes.`
        }
      );

      let sfxMutation = null;
      if (args.autoSfx && !args.dryRun && res.status !== 'failed') {
        const sfx = await ctx.media.call<{ filePath: string }>('media.resolve_sfx', {
          sfxType: args.sfxType,
          sfxDirs: effSfxDirs
        });
        sfxMutation = await ctx.safety.mutate(
          'timeline.insertSfxBatch',
          {
            sequenceName: args.sequenceName,
            audioTrackIndex: args.sfxAudioTrackIndex,
            gainDb: effSfxGain,
            placements: [{ filePath: sfx.filePath, timeSec: t0 }]
          },
          { requiredCapability: 'sequence.edit' }
        );
      }
      return jsonResponse(sfxMutation ? { zoomMutation: res, sfxMutation } : res, res.status === 'failed');
    }
  });

  // 15. color_lumetri
  registry.register({
    name: 'color_lumetri',
    description:
      'Lumetri Color & Auto-Color Match: action="apply" grades a clip (exposure, contrast, shadows, temperature, saturation, LUT); action="auto_match" matches color/exposure between a reference clip/file and target clip via LAB/HSV analysis.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['apply', 'auto_match']).default('apply'),
      sequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      settings: LumetriSettingsSchema.optional(),
      referenceFilePath: z.string().optional(),
      targetFilePath: z.string().optional(),
      referenceTrackIndex: z.number().int().min(0).default(0),
      referenceClipIndex: z.number().int().min(0).default(0),
      refTimeSec: z.number().min(0).optional(),
      targetTimeSec: z.number().min(0).optional(),
      autoBackup: z.boolean().default(false),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'auto_match') {
        let refPath = args.referenceFilePath;
        let tgtPath = args.targetFilePath;
        if (!refPath || !tgtPath) {
          const seqRes = await ctx.hub.call(
            'sequence.inspect',
            { sequenceName: args.sequenceName, includeComponents: false },
            { requiredCapability: 'sequence.read', timeoutMs: 4000 }
          );
          if (seqRes.ok && typeof seqRes.data === 'object' && seqRes.data !== null) {
            const d = seqRes.data as {
              videoTracks?: Array<{ index: number; clips?: Array<{ index: number; mediaPath?: string }> }>;
            };
            const refTrack = d.videoTracks?.find((t) => t.index === args.referenceTrackIndex);
            const tgtTrack = d.videoTracks?.find((t) => t.index === args.trackIndex);
            refPath = refPath ?? refTrack?.clips?.find((c) => c.index === args.referenceClipIndex)?.mediaPath;
            tgtPath = tgtPath ?? tgtTrack?.clips?.find((c) => c.index === args.clipIndex)?.mediaPath;
          }
        }
        if (!refPath || !tgtPath) {
          return jsonResponse(
            { error: 'Provide referenceFilePath and targetFilePath or ensure both clips exist in the active sequence.' },
            true
          );
        }

        const match = await ctx.media.call<{
          recommendedLumetri: Record<string, number>;
          referenceStats: Record<string, number>;
          targetStats: Record<string, number>;
        }>('media.compute_color_match', {
          referencePath: refPath,
          targetPath: tgtPath,
          refTimeSec: args.refTimeSec,
          targetTimeSec: args.targetTimeSec
        });

        const mergedSettings = { ...match.recommendedLumetri, ...(args.settings ?? {}) };
        if (args.dryRun) {
          return jsonResponse({ status: 'not_applied', match, mergedSettings });
        }

        const mut = await ctx.safety.mutate(
          'color.lumetri',
          {
            sequenceName: args.sequenceName,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            settings: mergedSettings
          },
          {
            sequenceName: args.sequenceName,
            autoBackup: args.autoBackup,
            requiredCapability: 'lumetri.write'
          }
        );
        return jsonResponse({ match, lumetriMutation: mut }, mut.status === 'failed');
      }

      if (!args.settings) {
        return jsonResponse({ error: 'settings is required when action="apply".' }, true);
      }

      const res = await ctx.safety.mutate(
        'color.lumetri',
        {
          sequenceName: args.sequenceName,
          trackIndex: args.trackIndex,
          clipIndex: args.clipIndex,
          settings: args.settings
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          requiredCapability: 'lumetri.write'
        }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 16. audio_mix
  registry.register({
    name: 'audio_mix',
    description:
      'Audio Suite: "mix_duck" sets dB gain or keyframed music ducking; "analyze_loudness" measures EBU R128 LUFS/True Peak and optionally normalizes; "voice_polish" applies DeNoise/EQ/Dynamics + micro-crossfades; "sync_multicam" aligns 2+ audio tracks via FFT waveform correlation.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['mix_duck', 'analyze_loudness', 'voice_polish', 'sync_multicam']).default('mix_duck'),
      sequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      gainDb: z.number().min(-60).max(15).optional(),
      duckingRanges: z.array(TimeRangeSchema).optional(),
      baseDb: z.number().min(-60).max(15).default(0),
      duckDb: z.number().min(-60).max(15).default(-14),
      fadeSec: z.number().min(0.05).max(3).default(0.25),
      filePath: z.string().optional(),
      targetLufs: z.number().min(-30).max(-6).default(-14),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      applyGainToClip: z.boolean().default(false),
      applyMicroCrossfades: z.boolean().default(true),
      crossfadeFrames: z.number().int().min(1).max(15).default(3),
      audioPaths: z.array(z.string().min(1)).optional(),
      maxOffsetSec: z.number().min(1).max(300).default(60),
      applyTimelineShift: z.boolean().default(false),
      autoBackup: z.boolean().default(false),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'analyze_loudness') {
        if (!args.filePath) {
          return jsonResponse({ error: 'filePath is required when action="analyze_loudness".' }, true);
        }
        const analysis = await ctx.media.call<{
          integratedLufs: number;
          loudnessRangeLu: number;
          truePeakDbtp: number;
          recommendedGainDb: number;
        }>('media.analyze_loudness', {
          filePath: args.filePath,
          targetLufs: args.targetLufs,
          startSec: args.startSec,
          endSec: args.endSec
        });
        if (!args.applyGainToClip) {
          return jsonResponse(analysis);
        }
        const clampedGain = Math.max(-36, Math.min(15, analysis.recommendedGainDb));
        const mixRes = await ctx.safety.mutate(
          'audio.mix',
          {
            sequenceName: args.sequenceName,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            gainDb: clampedGain
          },
          { requiredCapability: 'audio.write', dryRun: args.dryRun }
        );
        return jsonResponse({ analysis, mixMutation: mixRes }, mixRes.status === 'failed');
      }

      if (args.action === 'voice_polish') {
        const polishRes = await ctx.safety.mutate(
          'audio.voicePolish',
          {
            sequenceName: args.sequenceName,
            trackIndex: args.trackIndex,
            clipIndex: args.clipIndex,
            gainDb: args.gainDb
          },
          {
            sequenceName: args.sequenceName,
            autoBackup: args.autoBackup,
            dryRun: args.dryRun,
            requiredCapability: 'audio.write'
          }
        );

        let fadeRes = null;
        if (args.applyMicroCrossfades && !args.dryRun && polishRes.status !== 'failed') {
          fadeRes = await ctx.safety.mutate(
            'audio.applyMicroCrossfades',
            {
              sequenceName: args.sequenceName,
              trackIndex: args.trackIndex,
              durationFrames: args.crossfadeFrames
            },
            { requiredCapability: 'transitions.write' }
          );
        }
        return jsonResponse({ voicePolish: polishRes, microCrossfades: fadeRes }, polishRes.status === 'failed');
      }

      if (args.action === 'sync_multicam') {
        if (!args.audioPaths || args.audioPaths.length < 2) {
          return jsonResponse({ error: 'audioPaths (min 2 files) is required when action="sync_multicam".' }, true);
        }
        const syncResult = await ctx.media.call<{
          tracks: Array<{ trackIndex: number; filePath: string; offsetSec: number; confidence: number }>;
        }>('media.sync_multicam_audio', {
          audioPaths: args.audioPaths,
          maxOffsetSec: args.maxOffsetSec
        });

        if (!args.applyTimelineShift) {
          return jsonResponse(syncResult);
        }
        const moveOps = syncResult.tracks
          .filter((t) => t.trackIndex > 0 && Math.abs(t.offsetSec) > 0.01)
          .map((t) => ({
            action: 'move' as const,
            trackType: 'audio' as const,
            trackIndex: t.trackIndex,
            clipIndex: 0,
            deltaSec: t.offsetSec
          }));
        if (moveOps.length === 0) {
          return jsonResponse({ syncResult, timelineMutation: { status: 'not_applied', note: 'Tracks already aligned.' } });
        }
        const mutation = await ctx.safety.mutate(
          'timeline.editClips',
          { sequenceName: args.sequenceName, operations: moveOps },
          { sequenceName: args.sequenceName, autoBackup: args.autoBackup, dryRun: args.dryRun, requiredCapability: 'sequence.edit' }
        );
        return jsonResponse({ syncResult, timelineMutation: mutation }, mutation.status === 'failed');
      }

      // action === 'mix_duck'
      const res = await ctx.safety.mutate(
        'audio.mix',
        {
          sequenceName: args.sequenceName,
          trackIndex: args.trackIndex,
          clipIndex: args.clipIndex,
          gainDb: args.gainDb,
          duckingRanges: args.duckingRanges,
          baseDb: args.baseDb,
          duckDb: args.duckDb,
          fadeSec: args.fadeSec
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          requiredCapability: 'audio.write'
        }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 17. media_analyze
  registry.register({
    name: 'media_analyze',
    description:
      'Media Pre-Processor & Beat/Scene Detector: action="preprocess" runs Auto-Briefing (probe, EBU R128 LUFS, cached silences, topic sample); action="beats_and_scenes" detects BPM beats and visual scene cuts (optionally adding timeline markers).',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['preprocess', 'beats_and_scenes']).default('preprocess'),
      filePath: z.string().optional(),
      sequenceName: z.string().optional(),
      includeTopicSample: z.boolean().default(true),
      language: z.string().optional(),
      detectBeats: z.boolean().default(true),
      detectScenes: z.boolean().default(true),
      sceneThreshold: z.number().min(0.1).max(0.95).default(0.38),
      addMarkersToSequence: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'beats_and_scenes') {
        if (!args.filePath) {
          return jsonResponse({ error: 'filePath is required when action="beats_and_scenes".' }, true);
        }
        const beats = args.detectBeats
          ? await ctx.media.call<{ bpm: number; beats: Array<{ timeSec: number; strength: number }> }>(
              'media.detect_beats',
              { filePath: args.filePath }
            )
          : null;
        const scenes = args.detectScenes
          ? await ctx.media.call<{ sceneCuts: Array<{ timeSec: number; score: number }> }>(
              'media.detect_scenes',
              { filePath: args.filePath, threshold: args.sceneThreshold }
            )
          : null;

        let markerResult = null;
        if (args.addMarkersToSequence) {
          const markers = [
            ...(beats?.beats.map((b, idx) => ({
              timeSec: b.timeSec,
              durationSec: 0,
              name: `Beat ${idx + 1}`,
              comments: `BPM ${beats.bpm} (str=${b.strength})`,
              colorIndex: 1
            })) ?? []),
            ...(scenes?.sceneCuts.map((s, idx) => ({
              timeSec: s.timeSec,
              durationSec: 0,
              name: `Scene ${idx + 1}`,
              comments: `Score ${s.score}`,
              colorIndex: 3
            })) ?? [])
          ];
          if (markers.length > 0) {
            markerResult = await ctx.safety.mutate(
              'timeline.manageMarkers',
              { sequenceName: args.sequenceName, action: 'create', markers },
              { requiredCapability: 'markers.write' }
            );
          }
        }
        return jsonResponse({ beats, scenes, markerResult });
      }

      // action === 'preprocess'
      let mediaPath = args.filePath;
      let seqMeta: Record<string, unknown> | undefined;
      try {
        const seqRes = await ctx.hub.call(
          'sequence.inspect',
          { sequenceName: args.sequenceName, includeComponents: false },
          { requiredCapability: 'sequence.read', timeoutMs: 5000 }
        );
        if (seqRes.ok && typeof seqRes.data === 'object' && seqRes.data !== null) {
          const d = seqRes.data as {
            name?: string;
            width?: number;
            height?: number;
            fps?: number;
            videoTracks?: Array<{ clips?: Array<{ mediaPath?: string }> }>;
            audioTracks?: Array<{ clips?: Array<{ mediaPath?: string }> }>;
          };
          seqMeta = { name: d.name, width: d.width, height: d.height, fps: d.fps };
          if (!mediaPath) {
            mediaPath =
              d.videoTracks?.flatMap((t) => t.clips ?? []).find((c) => c.mediaPath)?.mediaPath ??
              d.audioTracks?.flatMap((t) => t.clips ?? []).find((c) => c.mediaPath)?.mediaPath;
          }
        }
      } catch {
        // Offline media-only preprocessing is valid if filePath was provided
      }
      if (!mediaPath) {
        return jsonResponse({ error: 'Provide filePath or open a sequence with media in Premiere.' }, true);
      }

      const res = await ctx.media.call<Record<string, unknown>>(
        'media.preprocess_video',
        {
          filePath: mediaPath,
          sequenceMeta: seqMeta,
          includeTopicSample: args.includeTopicSample,
          language: args.language
        },
        180_000
      );

      const { keepRanges: _omitRanges, ...summary } = res;
      return jsonResponse(summary);
    }
  });
}

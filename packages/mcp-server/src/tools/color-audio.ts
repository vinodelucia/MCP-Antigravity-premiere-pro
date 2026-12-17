import { z } from 'zod';
import { LumetriSettingsSchema, TimeRangeSchema } from '@premiere-studio/contracts';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerColorAudioTools(registry: ToolRegistry): void {
  registry.register({
    name: 'color_lumetri_manage',
    description:
      'Applies Lumetri Color grading (Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Temperature, Tint, Saturation, Vibrance, LUT) or action="auto_match" to match color/exposure between a reference clip and a target clip.',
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
            const d = seqRes.data as { videoTracks?: Array<{ index: number; clips?: Array<{ index: number; mediaPath?: string }> }> };
            const refTrack = d.videoTracks?.find((t) => t.index === args.referenceTrackIndex);
            const tgtTrack = d.videoTracks?.find((t) => t.index === args.trackIndex);
            refPath = refPath ?? refTrack?.clips?.find((c) => c.index === args.referenceClipIndex)?.mediaPath;
            tgtPath = tgtPath ?? tgtTrack?.clips?.find((c) => c.index === args.clipIndex)?.mediaPath;
          }
        }
        if (!refPath || !tgtPath) {
          return jsonResponse({ error: 'Provide referenceFilePath and targetFilePath or ensure both clips exist in the active sequence.' }, true);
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

  registry.register({
    name: 'audio_mix_manage',
    description:
      'Adjusts audio clip gain in dB or applies automated keyframed audio ducking envelopes around voice segments.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      gainDb: z.number().min(-60).max(15).optional(),
      duckingRanges: z.array(TimeRangeSchema).optional(),
      baseDb: z.number().min(-60).max(15).default(0),
      duckDb: z.number().min(-60).max(15).default(-14),
      fadeSec: z.number().min(0.05).max(3).default(0.25),
      autoBackup: z.boolean().default(false),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('audio.mix', args, {
        sequenceName: args.sequenceName,
        autoBackup: args.autoBackup,
        dryRun: args.dryRun,
        requiredCapability: 'audio.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'audio_analyze_loudness',
    description:
      'Measures EBU R128 Integrated LUFS, Loudness Range (LU), and True Peak (dBTP) via FFmpeg, and optionally normalizes a clip gain in Premiere.',
    profile: 'standard',
    inputSchema: z.object({
      filePath: z.string().min(1),
      targetLufs: z.number().min(-30).max(-6).default(-14),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      applyGainToClip: z.boolean().default(false),
      sequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0)
    }),
    handler: async (args, ctx) => {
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
        { requiredCapability: 'audio.write' }
      );
      return jsonResponse({ analysis, mixMutation: mixRes }, mixRes.status === 'failed');
    }
  });

  registry.register({
    name: 'media_beat_and_scene_detect',
    description:
      'Detects musical beats (BPM + timestamps) and visual scene cuts in media, optionally placing Premiere Pro timeline markers.',
    profile: 'standard',
    inputSchema: z.object({
      filePath: z.string().min(1),
      detectBeats: z.boolean().default(true),
      detectScenes: z.boolean().default(true),
      sceneThreshold: z.number().min(0.1).max(0.95).default(0.38),
      addMarkersToSequence: z.boolean().default(false),
      sequenceName: z.string().optional()
    }),
    handler: async (args, ctx) => {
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
  });

  registry.register({
    name: 'audio_sync_multicam',
    description:
      'AutoSync Multi-Cam: aligns 2+ camera/recorder audio files via FFT waveform cross-correlation and returns exact time offsets in seconds.',
    profile: 'standard',
    inputSchema: z.object({
      audioPaths: z.array(z.string().min(1)).min(2),
      maxOffsetSec: z.number().min(1).max(300).default(60),
      applyTimelineShift: z.boolean().default(false),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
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
        { sequenceName: args.sequenceName, autoBackup: args.autoBackup, requiredCapability: 'sequence.edit' }
      );
      return jsonResponse({ syncResult, timelineMutation: mutation }, mutation.status === 'failed');
    }
  });

  registry.register({
    name: 'audio_voice_polish',
    description:
      'Applies a voice cleanup chain (DeNoise / Parametric EQ / Dynamics), optional gain normalization in dB, and optional micro-crossfades across clip cuts.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      gainDb: z.number().min(-36).max(15).optional(),
      applyMicroCrossfades: z.boolean().default(true),
      crossfadeFrames: z.number().int().min(1).max(15).default(3),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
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
  });
}

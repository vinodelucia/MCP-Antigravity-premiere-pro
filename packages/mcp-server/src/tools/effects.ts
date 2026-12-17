import fs from 'node:fs';
import { z } from 'zod';
import { KeyframePointSchema, type KeyframePoint } from '@premiere-studio/contracts';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerEffectsTools(registry: ToolRegistry): void {
  registry.register({
    name: 'effects_list_available',
    description: 'Enumerates all installed video effects, audio effects, video transitions, and audio transitions in Premiere Pro.',
    profile: 'standard',
    inputSchema: z.object({}),
    handler: async (_args, ctx) => {
      const res = await ctx.hub.call('effects.listAvailable', {}, { requiredCapability: 'effects.read' });
      return jsonResponse(res, !res.ok);
    }
  });

  registry.register({
    name: 'clip_effects_manage',
    description: 'Inspects clip effects/components or adds a video/audio effect to a timeline clip.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      action: z.enum(['inspect', 'add']).default('inspect'),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      effectName: z.string().optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'inspect') {
        const res = await ctx.hub.call('effects.manage', args, { requiredCapability: 'effects.read' });
        return jsonResponse(res, !res.ok);
      }
      const res = await ctx.safety.mutate('effects.manage', args, {
        requiredCapability: 'effects.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'clip_parameters_and_keyframes',
    description:
      'Sets a static parameter value or injects keyframe animations (linear, bezier, hold, ease_in, ease_out, ease_in_out) on any clip component property (e.g., Motion -> Scale, Position, Opacity).',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      componentName: z.string().default('Motion'),
      propertyName: z.string().min(1),
      value: z.union([z.number(), z.array(z.number()), z.boolean(), z.string()]).optional(),
      keyframes: z.array(KeyframePointSchema).optional(),
      timeMode: z.enum(['clip_relative', 'sequence', 'source']).default('clip_relative'),
      autoBackup: z.boolean().default(false),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('parameters.keyframes', args, {
        sequenceName: args.sequenceName,
        autoBackup: args.autoBackup,
        dryRun: args.dryRun,
        requiredCapability: 'keyframes.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_apply_transitions',
    description: 'Applies a video or audio transition (e.g., Cross Dissolve, Constant Power) to the start or end of a timeline clip.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      transitionName: z.string().default('Cross Dissolve'),
      position: z.enum(['start', 'end']).default('end'),
      durationFrames: z.number().int().min(1).max(300).default(15)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('transitions.apply', args, {
        requiredCapability: 'transitions.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'clip_auto_zoom',
    description:
      'AutoZoom: mode="single" applies smooth eased punch-in/punch-out Motion Scale keyframes on one clip; mode="sequence_rhythmic" applies dynamic talking-head zooms across the whole track (punch_in_out, alternating_cuts, or slow_push), optionally aligned to transcriptPath and paired with subtle AutoSFX on A3.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      mode: z.enum(['single', 'sequence_rhythmic']).default('single'),
      pattern: z.enum(['punch_in_out', 'alternating_cuts', 'slow_push']).default('punch_in_out'),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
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
              const d = seqRes.data as { videoTracks?: Array<{ index: number; clips?: Array<{ startSec: number; endSec: number }> }> } | undefined;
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

  registry.register({
    name: 'mogrt_manage',
    description: 'Imports a Motion Graphics Template (.mogrt) onto a track and/or updates its Essential Graphics text/numeric properties.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      action: z.enum(['import', 'update']).default('import'),
      mogrtPath: z.string().optional(),
      timeSec: z.number().min(0).default(0),
      videoTrackIndex: z.number().int().min(0).default(1),
      audioTrackIndex: z.number().int().min(0).default(1),
      clipIndex: z.number().int().min(0).optional(),
      properties: z.record(z.unknown()).optional()
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('mogrt.manage', args, {
        requiredCapability: 'mogrt.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });
}

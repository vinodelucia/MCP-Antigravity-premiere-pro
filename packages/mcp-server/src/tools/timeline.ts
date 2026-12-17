import { z } from 'zod';
import { TimeRangeSchema, TimelineEditOpSchema } from '@premiere-studio/contracts';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerTimelineTools(registry: ToolRegistry): void {
  registry.register({
    name: 'sequence_inspect',
    description:
      'Inspects the active or named Premiere Pro sequence (compact by default: resolution, fps, playhead, non-empty tracks, clips, and markers; set includeComponents=true only when effect properties are needed).',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      includeComponents: z.boolean().default(false),
      includeEmptyTracks: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.hub.call(
        'sequence.inspect',
        {
          sequenceName: args.sequenceName,
          includeComponents: args.includeComponents,
          includeEmptyTracks: args.includeEmptyTracks
        },
        { requiredCapability: 'sequence.read' }
      );
      return jsonResponse(res, !res.ok);
    }
  });

  registry.register({
    name: 'sequence_create_or_clone',
    description:
      'Creates a new sequence or clones an existing one, optionally resizing dimensions for 9:16 (1080x1920), 1:1 (1080x1080), or 4:5 (1080x1350).',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['clone', 'create']).default('clone'),
      sequenceName: z.string().optional(),
      newName: z.string().optional(),
      width: z.number().int().min(128).max(7680).optional(),
      height: z.number().int().min(128).max(4320).optional(),
      activate: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('sequence.createOrClone', args, {
        requiredCapability: 'sequence.snapshot'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_edit_clips',
    description:
      'Performs timeline edits in batch: razor cuts, ripple_delete, remove, trim, move, enable/disable, speed change, or batch_keep_ranges.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      operations: z.array(TimelineEditOpSchema).min(1),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const needsRazor = args.operations.some(
        (op) => op.action === 'razor' || op.action === 'batch_keep_ranges'
      );
      const res = await ctx.safety.mutate(
        'timeline.editClips',
        { sequenceName: args.sequenceName, operations: args.operations },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          requiredCapability: needsRazor ? 'sequence.razor' : 'sequence.edit'
        }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_insert_media',
    description:
      'Inserts or overwrites a project media item (or local file path) onto a specific sequence video/audio track at a given timestamp.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      itemName: z.string().optional(),
      nodeId: z.string().optional(),
      filePath: z.string().optional(),
      timeSec: z.number().min(0).default(0),
      videoTrackIndex: z.number().int().min(0).default(0),
      audioTrackIndex: z.number().int().min(0).default(0),
      overwrite: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('timeline.insertMedia', args, {
        requiredCapability: 'sequence.edit'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_manage_markers',
    description: 'Creates, lists, or clears sequence markers (single or batch) with names, comments, duration, and color.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      action: z.enum(['list', 'create', 'clear']).default('create'),
      markers: z
        .array(
          z.object({
            timeSec: z.number().min(0),
            durationSec: z.number().min(0).default(0),
            name: z.string().default('Marker'),
            comments: z.string().default(''),
            colorIndex: z.number().int().min(0).max(7).optional()
          })
        )
        .optional(),
      timeSec: z.number().min(0).optional(),
      durationSec: z.number().min(0).optional(),
      name: z.string().optional(),
      comments: z.string().optional(),
      colorIndex: z.number().int().min(0).max(7).optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list') {
        const res = await ctx.hub.call('timeline.manageMarkers', args, {
          requiredCapability: 'sequence.read'
        });
        return jsonResponse(res, !res.ok);
      }
      const res = await ctx.safety.mutate('timeline.manageMarkers', args, {
        requiredCapability: 'markers.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_set_playhead',
    description: 'Moves the active sequence playhead to an exact timestamp in seconds.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      timeSec: z.number().min(0)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('sequence.setPlayhead', args, {
        requiredCapability: 'playhead.control'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_manage_tracks',
    description: 'Mutes/unmutes or locks/unlocks video or audio tracks on the sequence.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0),
      muted: z.boolean().optional(),
      locked: z.boolean().optional()
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('timeline.manageTracks', args, {
        requiredCapability: 'sequence.edit'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_auto_podcast',
    description:
      'AutoPodcast: analyzes synced multi-cam speaker audio tracks to compute active speaker switches and optionally applies razor + enable/disable cuts on the sequence.',
    profile: 'full',
    inputSchema: z.object({
      audioPaths: z.array(z.string().min(1)).min(2),
      windowSec: z.number().min(0.1).max(2).default(0.25),
      minShotSec: z.number().min(0.5).max(30).default(2.0),
      switchMarginDb: z.number().min(0.5).max(20).default(3.5),
      applyToSequence: z.boolean().default(false),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const analysis = await ctx.media.call<{
        speakerCount: number;
        segments: Array<{ speakerIndex: number; startSec: number; endSec: number }>;
      }>('media.analyze_podcast_speakers', {
        audioPaths: args.audioPaths,
        windowSec: args.windowSec,
        minShotSec: args.minShotSec,
        switchMarginDb: args.switchMarginDb
      });

      if (!args.applyToSequence || args.dryRun) {
        return jsonResponse({
          status: args.dryRun ? 'not_applied' : 'verified',
          backend: 'media-worker',
          analysis
        });
      }

      const cutOps = analysis.segments.slice(1).map((seg) => ({
        action: 'razor' as const,
        timeSec: seg.startSec,
        trackType: 'video' as const
      }));

      const res = await ctx.safety.mutate(
        'timeline.editClips',
        { sequenceName: args.sequenceName, operations: cutOps },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          requiredCapability: 'sequence.razor'
        }
      );

      return jsonResponse({ analysis, timelineMutation: res }, res.status === 'failed');
    }
  });

  registry.register({
    name: 'timeline_generate_fcpxml',
    description:
      'Generates a Premiere-native xmeml v4 XML file from massive keepRanges[] (much faster than hundreds of razor calls) and optionally imports it into the active project.',
    profile: 'standard',
    inputSchema: z.object({
      mediaPath: z.string().min(1),
      keepRanges: z.array(TimeRangeSchema).min(1),
      sequenceName: z.string().default('AI_XML_Cut'),
      width: z.number().int().min(128).max(7680).optional(),
      height: z.number().int().min(128).max(4320).optional(),
      fps: z.number().min(1).max(120).optional(),
      outputPath: z.string().optional(),
      importToProject: z.boolean().default(false),
      targetBin: z.string().default('AI_Sequences')
    }),
    handler: async (args, ctx) => {
      const xmlRes = await ctx.media.call<{ xmlPath: string }>(
        'media.generate_fcpxml',
        {
          mediaPath: args.mediaPath,
          keepRanges: args.keepRanges,
          sequenceName: args.sequenceName,
          width: args.width,
          height: args.height,
          fps: args.fps,
          outputPath: args.outputPath
        },
        60_000
      );

      let importMutation = null;
      if (args.importToProject) {
        importMutation = await ctx.safety.mutate(
          'project.importFcpxml',
          { xmlPath: xmlRes.xmlPath, targetBin: args.targetBin },
          { requiredCapability: 'project.write' }
        );
      }
      return jsonResponse({ xml: xmlRes, importMutation });
    }
  });
}

import { z } from 'zod';
import { TimeRangeSchema, TimelineEditOpSchema } from '../../contracts/tools.js';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerTimelineTools(registry: ToolRegistry): void {
  // 8. sequence_manage
  registry.register({
    name: 'sequence_manage',
    description:
      'Inspects (compact by default), creates, clones/resizes (e.g. 1080x1920, 1080x1080, 1080x1350), or captures a full style snapshot of a Premiere Pro sequence.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['inspect', 'create', 'clone', 'style_snapshot']).default('inspect'),
      sequenceName: z.string().optional(),
      newName: z.string().optional(),
      width: z.number().int().min(128).max(7680).optional(),
      height: z.number().int().min(128).max(4320).optional(),
      activate: z.boolean().default(true),
      includeComponents: z.boolean().default(false),
      includeEmptyTracks: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'inspect') {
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
      if (args.action === 'style_snapshot') {
        const res = await ctx.hub.call(
          'sequence.styleSnapshot',
          { sequenceName: args.sequenceName },
          { requiredCapability: 'sequence.read', timeoutMs: 25_000 }
        );
        return jsonResponse(res, !res.ok);
      }
      const res = await ctx.safety.mutate(
        'sequence.createOrClone',
        {
          action: args.action,
          sequenceName: args.sequenceName,
          newName: args.newName,
          width: args.width,
          height: args.height,
          activate: args.activate
        },
        { requiredCapability: 'sequence.snapshot' }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 9. timeline_edit
  registry.register({
    name: 'timeline_edit',
    description:
      'Timeline editor: mode="edit_clips" runs batch razor, ripple_delete, remove, trim, move, enable, speed, or batch_keep_ranges; mode="insert_media" places a project item or local file on a video/audio track.',
    profile: 'core',
    inputSchema: z.object({
      mode: z.enum(['edit_clips', 'insert_media']).default('edit_clips'),
      sequenceName: z.string().optional(),
      operations: z.array(TimelineEditOpSchema).optional(),
      itemName: z.string().optional(),
      nodeId: z.string().optional(),
      filePath: z.string().optional(),
      timeSec: z.number().min(0).default(0),
      trackType: z.enum(['video', 'audio']).optional(),
      videoTrackIndex: z.number().int().min(0).default(0),
      audioTrackIndex: z.number().int().min(0).default(0),
      overwrite: z.boolean().default(true),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.mode === 'insert_media') {
        const res = await ctx.safety.mutate(
          'timeline.insertMedia',
          {
            sequenceName: args.sequenceName,
            itemName: args.itemName,
            nodeId: args.nodeId,
            filePath: args.filePath,
            timeSec: args.timeSec,
            trackType: args.trackType,
            videoTrackIndex: args.videoTrackIndex,
            audioTrackIndex: args.audioTrackIndex,
            overwrite: args.overwrite
          },
          {
            sequenceName: args.sequenceName,
            autoBackup: args.autoBackup,
            dryRun: args.dryRun,
            requiredCapability: 'sequence.edit'
          }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      if (!args.operations || args.operations.length === 0) {
        return jsonResponse({ error: 'operations array is required when mode="edit_clips".' }, true);
      }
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

  // 10. timeline_utility
  registry.register({
    name: 'timeline_utility',
    description:
      'Timeline utilities: set playhead position ("set_playhead"), mute/lock tracks ("manage_tracks"), or list/create/clear sequence markers ("markers_list" | "markers_create" | "markers_clear").',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum([
        'set_playhead',
        'manage_tracks',
        'markers_list',
        'markers_create',
        'markers_clear'
      ]),
      sequenceName: z.string().optional(),
      timeSec: z.number().min(0).optional(),
      trackType: z.enum(['video', 'audio']).default('video'),
      trackIndex: z.number().int().min(0).default(0),
      muted: z.boolean().optional(),
      locked: z.boolean().optional(),
      addVideoTracks: z.number().int().min(0).max(16).optional(),
      addAudioTracks: z.number().int().min(0).max(16).optional(),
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
      durationSec: z.number().min(0).optional(),
      name: z.string().optional(),
      comments: z.string().optional(),
      colorIndex: z.number().int().min(0).max(7).optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'set_playhead') {
        if (args.timeSec === undefined) {
          return jsonResponse({ error: 'timeSec is required when action="set_playhead".' }, true);
        }
        const res = await ctx.safety.mutate(
          'sequence.setPlayhead',
          { sequenceName: args.sequenceName, timeSec: args.timeSec },
          { requiredCapability: 'playhead.control' }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      if (args.action === 'manage_tracks') {
        const res = await ctx.safety.mutate(
          'timeline.manageTracks',
          {
            sequenceName: args.sequenceName,
            trackType: args.trackType,
            trackIndex: args.trackIndex,
            muted: args.muted,
            locked: args.locked,
            addVideoTracks: args.addVideoTracks,
            addAudioTracks: args.addAudioTracks
          },
          { requiredCapability: 'sequence.edit' }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      const markerAction =
        args.action === 'markers_list'
          ? 'list'
          : args.action === 'markers_clear'
            ? 'clear'
            : 'create';

      const payload = {
        sequenceName: args.sequenceName,
        action: markerAction,
        markers: args.markers,
        timeSec: args.timeSec,
        durationSec: args.durationSec,
        name: args.name,
        comments: args.comments,
        colorIndex: args.colorIndex
      };

      if (markerAction === 'list') {
        const res = await ctx.hub.call('timeline.manageMarkers', payload, {
          requiredCapability: 'sequence.read'
        });
        return jsonResponse(res, !res.ok);
      }

      const res = await ctx.safety.mutate('timeline.manageMarkers', payload, {
        requiredCapability: 'markers.write'
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 11. timeline_fcpxml
  registry.register({
    name: 'timeline_fcpxml',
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

  // 12. timeline_auto_podcast
  registry.register({
    name: 'timeline_auto_podcast',
    description:
      'AutoPodcast: analyzes synced multi-cam speaker audio tracks to compute active speaker switches and optionally applies razor cuts on the sequence.',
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
}

import { z } from 'zod';
import { AspectRatioPresetSchema, CaptionStyleSchema } from '../../contracts/tools.js';
import { jsonResponse, type ToolRegistry } from '../registry.js';
import { resolveInitialPrompt } from './helpers.js';

export function registerAiSocialTools(registry: ToolRegistry): void {
  // 22. ai_smart_reframe
  registry.register({
    name: 'ai_smart_reframe',
    description:
      'Smart Reframe (AutoResize 16:9 -> 9:16 / 1:1 / 4:5): tracks primary face (YuNet) or salient motion with full-frame fill (zero black bars), supports 2-speaker podcast Split-Screen (layout="auto"|"split_screen"), and optionally clones sequence + injects keyframes across all clips.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().min(1),
      targetAspect: AspectRatioPresetSchema.default('9:16'),
      layout: z.enum(['auto', 'single', 'split_screen']).default('auto'),
      targetWidth: z.number().int().min(128).max(4320).optional(),
      targetHeight: z.number().int().min(128).max(4320).optional(),
      analysisFps: z.number().min(1).max(30).default(6),
      smoothing: z.number().min(0.05).max(1).default(0.28),
      extraZoomPct: z.number().min(0).max(50).default(0),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      applyToSequence: z.boolean().default(false),
      applyToAllClips: z.boolean().default(true),
      cloneSequenceName: z.string().optional(),
      sourceSequenceName: z.string().optional(),
      trackIndex: z.number().int().min(0).default(0),
      clipIndex: z.number().int().min(0).default(0),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      ctx.hub.emitProgress('AutoResize', `Rastreando ${args.targetAspect} (${args.layout})...`, 25);
      const trackResult = await ctx.media.call<{
        targetWidth: number;
        targetHeight: number;
        resolvedLayout?: 'single' | 'split_screen';
        twoFaceRatio?: number;
        scalePercent: number;
        keyframes: Array<{
          timeSec: number;
          positionNormalized: [number, number];
          interpolation: string;
        }>;
        splitScreen?: {
          scalePercent: number;
          zeroBlackBarsGuaranteed: boolean;
          topPanel: {
            cropBottomPct: number;
            keyframes: Array<{ timeSec: number; positionNormalized: [number, number]; interpolation: string }>;
          };
          bottomPanel: {
            cropTopPct: number;
            keyframes: Array<{ timeSec: number; positionNormalized: [number, number]; interpolation: string }>;
          };
        } | null;
      }>('media.smart_reframe_track', {
        filePath: args.filePath,
        targetAspect: args.targetAspect,
        layout: args.layout,
        targetWidth: args.targetWidth,
        targetHeight: args.targetHeight,
        analysisFps: args.analysisFps,
        smoothing: args.smoothing,
        extraZoomPct: args.extraZoomPct,
        startSec: args.startSec,
        endSec: args.endSec
      });

      if (!args.applyToSequence || args.dryRun) {
        ctx.hub.emitProgress('AutoResize', 'Análise concluída', 100, false);
        return jsonResponse({
          status: args.dryRun ? 'not_applied' : 'verified',
          reframe: trackResult
        });
      }

      ctx.hub.emitProgress('AutoResize', 'Clonando e aplicando keyframes no Premiere...', 75);
      const targetSeqName =
        args.cloneSequenceName ?? `Reframe_${args.targetAspect.replace(':', 'x')}_${Date.now()}`;
      const cloneRes = await ctx.safety.mutate(
        'sequence.createOrClone',
        {
          action: 'clone',
          sequenceName: args.sourceSequenceName,
          newName: targetSeqName,
          width: trackResult.targetWidth,
          height: trackResult.targetHeight,
          activate: true
        },
        { requiredCapability: 'sequence.snapshot', autoBackup: args.autoBackup }
      );
      if (cloneRes.status === 'failed') {
        return jsonResponse({ reframe: trackResult, cloneRes }, true);
      }

      const reframeMutation = await ctx.safety.mutate(
        'timeline.applyReframe',
        {
          sequenceName: targetSeqName,
          trackIndex: args.trackIndex,
          clipIndex: args.clipIndex,
          applyToAllClips: args.applyToAllClips,
          resolvedLayout: trackResult.resolvedLayout ?? 'single',
          scalePercent: trackResult.scalePercent,
          keyframes: trackResult.keyframes.map((k) => ({
            timeSec: k.timeSec,
            value: k.positionNormalized,
            interpolation: k.interpolation
          })),
          splitScreen: trackResult.splitScreen ?? null
        },
        { requiredCapability: 'keyframes.write' }
      );

      ctx.hub.emitProgress('AutoResize', 'Reframe aplicado na timeline', 100, false);
      return jsonResponse(
        {
          targetSequence: targetSeqName,
          resolvedLayout: trackResult.resolvedLayout ?? 'single',
          twoFaceRatio: trackResult.twoFaceRatio ?? 0,
          reframe: {
            scalePercent: trackResult.scalePercent,
            keyframeCount: trackResult.keyframes.length
          },
          reframeMutation
        },
        reframeMutation.status === 'failed'
      );
    }
  });

  // 23. ai_captions
  registry.register({
    name: 'ai_captions',
    description:
      'AutoCaptions: turns transcriptPath (zero-token), filePath, or words into animated captions (hormozi_pop, karaoke_highlight, box_bounce, minimal_editorial, cinema_fade) with Brand Kit defaults, custom font/hex/marginV, .srt, .ass, and transparent alpha .mov overlay.',
    profile: 'core',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      words: z
        .array(z.object({ word: z.string(), startSec: z.number().min(0), endSec: z.number().min(0) }))
        .optional(),
      brandKitId: z.string().optional(),
      style: CaptionStyleSchema.optional(),
      width: z.number().int().min(128).max(4320).default(1080),
      height: z.number().int().min(128).max(4320).default(1920),
      fps: z.number().min(10).max(120).default(30),
      maxWordsPerLine: z.number().int().min(1).max(10).optional(),
      autoEmoji: z.boolean().optional(),
      uppercase: z.boolean().optional(),
      marginV: z.number().int().min(10).max(800).optional(),
      fontName: z.string().optional(),
      fontSize: z.number().int().min(20).max(160).optional(),
      primaryColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      highlightColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      outlineColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      renderMov: z.boolean().default(true),
      importToSequence: z.boolean().default(false),
      sequenceName: z.string().optional(),
      videoTrackIndex: z.number().int().min(0).default(1),
      language: z.string().optional(),
      modelSize: z.string().default('small')
    }),
    handler: async (args, ctx) => {
      const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
      const effStyle = args.style ?? kit?.captionStyle ?? 'hormozi_pop';
      const effAutoEmoji = args.autoEmoji ?? kit?.autoEmoji ?? true;
      const effUppercase = args.uppercase ?? kit?.uppercase ?? true;
      const effMaxWords = args.maxWordsPerLine ?? kit?.captionConfig?.maxWordsPerLine ?? 3;
      const effMarginV = args.marginV ?? kit?.captionConfig?.marginV;
      const effFont = args.fontName ?? kit?.captionConfig?.fontName;
      const effFontSize = args.fontSize ?? kit?.captionConfig?.fontSize;
      const effPrimary = args.primaryColorHex ?? kit?.captionConfig?.primaryColorHex;
      const effHighlight = args.highlightColorHex ?? kit?.captionConfig?.highlightColorHex;
      const effOutline = args.outlineColorHex ?? kit?.captionConfig?.outlineColorHex;

      let transcriptPath = args.transcriptPath;
      if (!transcriptPath && !args.words && args.filePath) {
        ctx.hub.emitProgress('AutoCaptions', 'Transcrevendo fala...', 20);
        const tr = await ctx.media.call<{ transcriptPath: string }>(
          'media.transcribe',
          {
            filePath: args.filePath,
            modelSize: args.modelSize,
            language: args.language,
            initialPrompt: resolveInitialPrompt({ brandKitId: args.brandKitId }, ctx)
          },
          600_000
        );
        transcriptPath = tr.transcriptPath;
      }
      if (!transcriptPath && (!args.words || args.words.length === 0)) {
        return jsonResponse({ error: 'Provide transcriptPath, words, or filePath with audible speech.' }, true);
      }

      ctx.hub.emitProgress('AutoCaptions', `Renderizando legenda (${effStyle})...`, 55);
      const capResult = await ctx.media.call<{
        movPath?: string | null;
        assPath: string;
        srtPath: string;
        cueCount: number;
      }>(
        'media.generate_animated_captions',
        {
          ...(args.words ? { words: args.words } : { transcriptPath }),
          style: effStyle,
          width: args.width,
          height: args.height,
          fps: args.fps,
          maxWordsPerLine: effMaxWords,
          autoEmoji: effAutoEmoji,
          uppercase: effUppercase,
          marginV: effMarginV,
          fontName: effFont,
          fontSize: effFontSize,
          primaryColorHex: effPrimary,
          highlightColorHex: effHighlight,
          outlineColorHex: effOutline,
          renderMov: args.renderMov
        },
        600_000
      );

      let insertMutation = null;
      if (args.importToSequence && capResult.movPath) {
        ctx.hub.emitProgress('AutoCaptions', 'Importando overlay alpha na trilha V2...', 85);
        insertMutation = await ctx.safety.mutate(
          'timeline.insertMedia',
          {
            sequenceName: args.sequenceName,
            filePath: capResult.movPath,
            timeSec: 0,
            videoTrackIndex: args.videoTrackIndex,
            audioTrackIndex: 0,
            overwrite: true
          },
          { requiredCapability: 'sequence.edit' }
        );
      }

      ctx.hub.emitProgress('AutoCaptions', 'Legendas geradas', 100, false);
      return jsonResponse({
        style: effStyle,
        brandKitId: args.brandKitId ?? null,
        cueCount: capResult.cueCount,
        assPath: capResult.assPath,
        srtPath: capResult.srtPath,
        movPath: capResult.movPath,
        insertMutation
      });
    }
  });

  // 24. ai_viral
  registry.register({
    name: 'ai_viral',
    description:
      'AutoViral & OpusClip Pipeline: "find_clips" scores 20-65s viral hooks from transcriptPath/segments/filePath; "discover_package" adds cost estimation + curation; "assemble_package" builds 9:16 sequences with Smart Reframe, AutoZoom Hook, and -14 LUFS normalization.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['find_clips', 'discover_package', 'assemble_package']).default('find_clips'),
      filePath: z.string().optional(),
      transcriptPath: z.string().optional(),
      segments: z
        .array(z.object({ startSec: z.number().min(0), endSec: z.number().min(0), text: z.string() }))
        .optional(),
      minDurationSec: z.number().min(5).max(120).default(20),
      maxDurationSec: z.number().min(10).max(180).default(65),
      topK: z.number().int().min(1).max(20).default(5),
      brandKitId: z.string().optional(),
      approvedClips: z
        .array(
          z.object({
            title: z.string().min(1),
            startSec: z.number().min(0),
            endSec: z.number().min(0)
          })
        )
        .optional(),
      captionStyle: CaptionStyleSchema.default('hormozi_pop'),
      autoZoomHook: z.boolean().default(true),
      modelSize: z.string().default('small'),
      language: z.string().default('pt')
    }),
    handler: async (args, ctx) => {
      if (args.action === 'find_clips') {
        let transcriptPath = args.transcriptPath;
        if (!transcriptPath && !args.segments && args.filePath) {
          const tr = await ctx.media.call<{ transcriptPath: string }>(
            'media.transcribe',
            { filePath: args.filePath, modelSize: args.modelSize, language: args.language },
            600_000
          );
          transcriptPath = tr.transcriptPath;
        }
        if (!transcriptPath && !args.segments) {
          return jsonResponse({ error: 'Provide transcriptPath, segments, or filePath.' }, true);
        }
        const res = await ctx.media.call('media.score_viral_candidates', {
          ...(args.segments ? { segments: args.segments } : { transcriptPath }),
          minDurationSec: args.minDurationSec,
          maxDurationSec: args.maxDurationSec,
          topK: args.topK
        });
        return jsonResponse(res);
      }

      if (!args.filePath) {
        return jsonResponse({ error: 'filePath is required for discover_package and assemble_package.' }, true);
      }

      if (args.action === 'discover_package') {
        const probe = await ctx.media.call<{ durationSec: number }>('media.probe', {
          filePath: args.filePath
        });
        const costEstimate = await ctx.media.call('system.estimate_job', {
          taskType: 'viral_curation',
          durationSec: probe.durationSec,
          clipCount: 1,
          currentModel: 'Hydrogen Low'
        });
        let transcriptPath = args.transcriptPath;
        if (!transcriptPath) {
          const tr = await ctx.media.call<{ transcriptPath: string }>(
            'media.transcribe',
            { filePath: args.filePath, language: args.language },
            600_000
          );
          transcriptPath = tr.transcriptPath;
        }
        const candidates = await ctx.media.call('media.score_viral_candidates', {
          transcriptPath,
          minDurationSec: args.minDurationSec,
          maxDurationSec: args.maxDurationSec,
          topK: args.topK
        });
        return jsonResponse({ phase: 'discover', transcriptPath, costEstimate, candidates });
      }

      // action === 'assemble_package'
      if (!args.approvedClips || args.approvedClips.length === 0) {
        return jsonResponse({ error: 'Provide approvedClips[] for action="assemble_package".' }, true);
      }

      const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
      const capStyle = kit?.captionStyle ?? args.captionStyle;
      const targetAspect = kit?.targetAspect ?? '9:16';

      const built: Array<Record<string, unknown>> = [];
      for (const clip of args.approvedClips) {
        const reframe = await ctx.media.call<{
          targetWidth: number;
          targetHeight: number;
          scalePercent: number;
          keyframes: Array<{ timeSec: number; positionNormalized: [number, number]; interpolation: string }>;
        }>('media.smart_reframe_track', {
          filePath: args.filePath,
          targetAspect,
          startSec: clip.startSec,
          endSec: clip.endSec
        });

        const loudness = await ctx.media.call<{
          integratedLufs: number;
          recommendedGainDb: number;
        }>('media.analyze_loudness', {
          filePath: args.filePath,
          targetLufs: kit?.targetLufs ?? -14,
          startSec: clip.startSec,
          endSec: clip.endSec
        });

        const seqName = clip.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
        const cloneRes = await ctx.safety.mutate(
          'sequence.createOrClone',
          {
            action: 'clone',
            newName: seqName,
            width: reframe.targetWidth,
            height: reframe.targetHeight,
            activate: true
          },
          { requiredCapability: 'sequence.snapshot' }
        );
        if (cloneRes.status === 'failed') {
          built.push({ title: clip.title, status: 'failed', error: cloneRes });
          continue;
        }

        await ctx.safety.mutate(
          'timeline.editClips',
          {
            sequenceName: seqName,
            operations: [
              {
                action: 'batch_keep_ranges',
                keepRanges: [{ startSec: clip.startSec, endSec: clip.endSec }],
                ripple: true
              }
            ]
          },
          { requiredCapability: 'sequence.razor' }
        );

        await ctx.safety.mutate(
          'parameters.keyframes',
          {
            sequenceName: seqName,
            trackType: 'video',
            trackIndex: 0,
            clipIndex: 0,
            componentName: 'Motion',
            propertyName: 'Scale',
            value: reframe.scalePercent
          },
          { requiredCapability: 'keyframes.write' }
        );

        const relKeyframes = reframe.keyframes.map((k) => ({
          timeSec: k.timeSec,
          value: k.positionNormalized,
          interpolation: k.interpolation
        }));

        if (relKeyframes.length > 0) {
          await ctx.safety.mutate(
            'parameters.keyframes',
            {
              sequenceName: seqName,
              trackType: 'video',
              trackIndex: 0,
              clipIndex: 0,
              componentName: 'Motion',
              propertyName: 'Position',
              keyframes: relKeyframes
            },
            { requiredCapability: 'keyframes.write' }
          );
        }

        if (args.autoZoomHook) {
          await ctx.safety.mutate(
            'parameters.keyframes',
            {
              sequenceName: seqName,
              trackType: 'video',
              trackIndex: 0,
              clipIndex: 0,
              componentName: 'Motion',
              propertyName: 'Scale',
              keyframes: [
                { timeSec: 0, value: reframe.scalePercent, interpolation: 'ease_out' },
                {
                  timeSec: 0.35,
                  value: Number((reframe.scalePercent * 1.12).toFixed(2)),
                  interpolation: 'ease_in_out'
                },
                { timeSec: 1.5, value: reframe.scalePercent, interpolation: 'ease_out' }
              ]
            },
            { requiredCapability: 'keyframes.write' }
          );
        }

        const clampedGain = Math.max(-36, Math.min(15, loudness.recommendedGainDb));
        await ctx.safety.mutate(
          'audio.mix',
          { sequenceName: seqName, trackIndex: 0, clipIndex: 0, gainDb: clampedGain },
          { requiredCapability: 'audio.write' }
        );

        built.push({
          title: clip.title,
          sequenceName: seqName,
          captionStyleRecommended: capStyle,
          appliedGainDb: clampedGain,
          status: 'assembled'
        });
      }

      return jsonResponse({ phase: 'assemble', targetAspect, built });
    }
  });
}

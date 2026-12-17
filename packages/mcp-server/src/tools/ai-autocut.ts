import fs from 'node:fs';
import { z } from 'zod';
import {
  AspectRatioPresetSchema,
  CaptionStyleSchema,
  TimeRangeSchema,
  type StyleProfile
} from '@premiere-studio/contracts';
import { jsonResponse, type McpContentBlock, type ToolRegistry } from '../registry.js';

function resolveInitialPrompt(
  args: { brandKitId?: string; glossary?: string[]; initialPrompt?: string },
  ctx: { brandKits: { get: (id: string) => { glossary?: string[] } | undefined } }
): string | undefined {
  const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
  const terms = [...(kit?.glossary ?? []), ...(args.glossary ?? [])].filter((t) => t.trim().length > 0);
  const parts: string[] = [];
  if (args.initialPrompt?.trim()) parts.push(args.initialPrompt.trim());
  if (terms.length > 0) parts.push(`Termos e nomes importantes: ${Array.from(new Set(terms)).join(', ')}.`);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function registerAiAutocutTools(registry: ToolRegistry): void {
  registry.register({
    name: 'ai_transcribe_media',
    description:
      'Transcribes audio/video locally using faster-whisper (CUDA RTX 3060 or CPU fallback) with optional client glossary / initialPrompt and persists transcriptPath + srtPath on disk. Returns compact metadata by default to save tokens.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().min(1),
      modelSize: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3-turbo']).default('small'),
      language: z.string().optional(),
      brandKitId: z.string().optional(),
      glossary: z.array(z.string()).optional(),
      initialPrompt: z.string().optional(),
      useCache: z.boolean().default(true),
      includeSegments: z.boolean().default(false),
      includeWords: z.boolean().default(false),
      includeSrt: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const initialPrompt = resolveInitialPrompt(args, ctx);
      ctx.hub.emitProgress('Whisper', 'Transcrevendo áudio com modelo ' + args.modelSize + '...', 20);
      const result = await ctx.media.call('media.transcribe', {
        filePath: args.filePath,
        modelSize: args.modelSize,
        language: args.language,
        useCache: args.useCache,
        includeSegments: args.includeSegments,
        includeWords: args.includeWords,
        includeSrt: args.includeSrt,
        initialPrompt
      }, 600_000);
      ctx.hub.emitProgress('Whisper', 'Transcrição concluída', 100, false);
      return jsonResponse(result);
    }
  });

  registry.register({
    name: 'ai_cut_by_phrase',
    description:
      '1-shot phrase cut: locates exact startPhrase around approxStartSec and endPhrase around approxEndSec via local CUDA Whisper (supporting optional glossary/brandKitId), then trims/ripples the active Premiere sequence keeping only that speech range.',
    profile: 'core',
    inputSchema: z.object({
      approxStartSec: z.number().min(0),
      startPhrase: z.string().min(1),
      approxEndSec: z.number().min(0),
      endPhrase: z.string().min(1),
      filePath: z.string().optional(),
      windowPaddingSec: z.number().min(5).max(90).default(18),
      language: z.string().default('pt'),
      modelSize: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3-turbo']).default('small'),
      brandKitId: z.string().optional(),
      glossary: z.array(z.string()).optional(),
      initialPrompt: z.string().optional(),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      let mediaPath = args.filePath;
      if (!mediaPath) {
        const seqRes = await ctx.hub.call(
          'sequence.inspect',
          { sequenceName: args.sequenceName, includeComponents: false },
          { requiredCapability: 'sequence.read' }
        );
        if (!seqRes.ok || typeof seqRes.data !== 'object' || seqRes.data === null) {
          return jsonResponse({ error: 'Could not inspect active sequence to resolve filePath.', details: seqRes.error }, true);
        }
        const seqData = seqRes.data as {
          videoTracks?: Array<{ clips?: Array<{ mediaPath?: string }> }>;
          audioTracks?: Array<{ clips?: Array<{ mediaPath?: string }> }>;
        };
        mediaPath =
          seqData.videoTracks?.flatMap((t) => t.clips ?? []).find((c) => c.mediaPath)?.mediaPath ??
          seqData.audioTracks?.flatMap((t) => t.clips ?? []).find((c) => c.mediaPath)?.mediaPath;
        if (!mediaPath) {
          return jsonResponse({ error: 'No mediaPath found on active sequence clips. Provide filePath explicitly.' }, true);
        }
      }

      ctx.hub.emitProgress('Corte por Frase', 'Localizando frases na janela...', 35);
      const initialPrompt = resolveInitialPrompt(args, ctx);
      const bounds = await ctx.media.call<{
        startSec: number;
        endSec: number;
        durationSec: number;
        startMatch: unknown;
        endMatch: unknown;
      }>(
        'media.find_phrase_boundaries',
        {
          filePath: mediaPath,
          approxStartSec: args.approxStartSec,
          startPhrase: args.startPhrase,
          approxEndSec: args.approxEndSec,
          endPhrase: args.endPhrase,
          windowPaddingSec: args.windowPaddingSec,
          language: args.language,
          modelSize: args.modelSize,
          initialPrompt
        },
        120_000
      );

      const mutation = await ctx.safety.mutate(
        'timeline.editClips',
        {
          sequenceName: args.sequenceName,
          operations: [
            {
              action: 'batch_keep_ranges',
              keepRanges: [{ startSec: bounds.startSec, endSec: bounds.endSec }],
              ripple: true
            }
          ]
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          dryRunSummary: `Would keep ${bounds.startSec}s -> ${bounds.endSec}s (${bounds.durationSec}s).`,
          dryRunPlan: bounds,
          requiredCapability: 'sequence.razor'
        }
      );

      return jsonResponse({ boundaries: bounds, timelineMutation: mutation }, mutation.status === 'failed');
    }
  });

  registry.register({
    name: 'ai_detect_silences',
    description:
      'AutoSilence: detects silent pauses via FFmpeg and computes padded keepRanges, optionally applying ripple cuts directly onto the active Premiere sequence.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().min(1),
      preprocessPath: z.string().optional(),
      thresholdDb: z.number().min(-70).max(-5).default(-35),
      minSilenceSec: z.number().min(0.1).max(10).default(0.45),
      paddingBeforeSec: z.number().min(0).max(1).default(0.08),
      paddingAfterSec: z.number().min(0).max(1).default(0.08),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      applyToTimeline: z.boolean().default(false),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      let analysis: {
        silences?: Array<{ startSec: number; endSec: number; durationSec: number }>;
        keepRanges: Array<{ startSec: number; endSec: number }>;
        removedSeconds: number;
        fromPreprocessCache?: boolean;
      } | null = null;

      if (args.preprocessPath && args.startSec === undefined && args.endSec === undefined && fs.existsSync(args.preprocessPath)) {
        try {
          const pre = JSON.parse(fs.readFileSync(args.preprocessPath, 'utf8')) as {
            keepRanges?: Array<{ startSec: number; endSec: number }>;
            silencesSummary?: { removedSeconds?: number };
          };
          if (pre.keepRanges && pre.keepRanges.length > 0) {
            analysis = {
              keepRanges: pre.keepRanges,
              removedSeconds: pre.silencesSummary?.removedSeconds ?? 0,
              fromPreprocessCache: true
            };
          }
        } catch {
          // Fall back to fresh detection
        }
      }

      if (!analysis) {
        analysis = await ctx.media.call<{
          silences: Array<{ startSec: number; endSec: number; durationSec: number }>;
          keepRanges: Array<{ startSec: number; endSec: number }>;
          removedSeconds: number;
        }>('media.detect_silences', {
          filePath: args.filePath,
          thresholdDb: args.thresholdDb,
          minSilenceSec: args.minSilenceSec,
          paddingBeforeSec: args.paddingBeforeSec,
          paddingAfterSec: args.paddingAfterSec,
          startSec: args.startSec,
          endSec: args.endSec
        });
      }

      if (!args.applyToTimeline) {
        return jsonResponse(analysis);
      }

      const mutation = await ctx.safety.mutate(
        'timeline.editClips',
        {
          sequenceName: args.sequenceName,
          operations: [{ action: 'batch_keep_ranges', keepRanges: analysis.keepRanges, ripple: true }]
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          dryRunSummary: `Would keep ${analysis.keepRanges.length} speech ranges and remove ${analysis.removedSeconds}s of silence.`,
          dryRunPlan: analysis,
          requiredCapability: 'sequence.razor'
        }
      );

      return jsonResponse({ analysis, timelineMutation: mutation }, mutation.status === 'failed');
    }
  });

  registry.register({
    name: 'ai_detect_bad_takes',
    description:
      'AutoRepeat PRO: analyzes transcriptPath (zero-token, incl. word timestamps), segments, or filePath to catch 2-5+ repeated takes, spoken retake cues ("peraí", "de novo", "errei"), and intra-segment stutters, keeping the cleanest final take with learned cut padding, 1-shot timeline cutting + micro-crossfades, and automatic Style Checkpoint saving.',
    profile: 'core',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      segments: z
        .array(
          z.object({
            startSec: z.number().min(0),
            endSec: z.number().min(0),
            text: z.string()
          })
        )
        .optional(),
      brandKitId: z.string().optional(),
      styleProfileId: z.string().optional(),
      similarityThreshold: z.number().min(0.2).max(0.95).default(0.50),
      maxGapSec: z.number().min(1).max(60).default(18),
      lookaheadSegments: z.number().int().min(1).max(12).default(4),
      customRetakeCues: z.array(z.string()).optional(),
      paddingBeforeSec: z.number().min(0).max(0.6).optional(),
      paddingAfterSec: z.number().min(0).max(0.6).optional(),
      durationSec: z.number().min(0).optional(),
      applyToTimeline: z.boolean().default(false),
      applyMicroCrossfades: z.boolean().default(true),
      crossfadeFrames: z.number().int().min(1).max(15).default(3),
      saveStyleCheckpoint: z.boolean().default(true),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false),
      modelSize: z.string().default('small'),
      language: z.string().optional()
    }),
    handler: async (args, ctx) => {
      let transcriptPath = args.transcriptPath;
      if (!transcriptPath && !args.segments && args.filePath) {
        ctx.hub.emitProgress('AutoRepeat PRO', 'Transcrevendo fala com timestamps...', 25);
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
      if (!transcriptPath && !args.segments) {
        return jsonResponse({ error: 'Provide transcriptPath, segments, or filePath.' }, true);
      }

      const styleProf = args.styleProfileId ? ctx.styleProfiles.get(args.styleProfileId) : undefined;
      const learnedPad = styleProf?.pacing.estimatedCutPaddingSec;
      const effPadBefore = args.paddingBeforeSec ?? learnedPad ?? 0.08;
      const effPadAfter = args.paddingAfterSec ?? learnedPad ?? 0.10;

      ctx.hub.emitProgress('AutoRepeat PRO', 'Detectando erros, recomeços e takes repetidos...', 55);
      const analysis = await ctx.media.call<{
        badTakeCount: number;
        badTakes: Array<Record<string, unknown>>;
        cutRanges: Array<{ startSec: number; endSec: number }>;
        keepRanges: Array<{ startSec: number; endSec: number }>;
        removedSeconds: number;
      }>('media.detect_bad_takes', {
        ...(args.segments ? { segments: args.segments } : { transcriptPath }),
        similarityThreshold: args.similarityThreshold,
        maxGapSec: args.maxGapSec,
        lookaheadSegments: args.lookaheadSegments,
        customRetakeCues: args.customRetakeCues,
        paddingBeforeSec: effPadBefore,
        paddingAfterSec: effPadAfter,
        durationSec: args.durationSec
      });

      if (!args.applyToTimeline || analysis.keepRanges.length === 0 || analysis.badTakeCount === 0) {
        ctx.hub.emitProgress('AutoRepeat PRO', 'Análise concluída', 100, false);
        return jsonResponse({ ...analysis, appliedPaddingSec: { before: effPadBefore, after: effPadAfter } });
      }

      ctx.hub.emitProgress('AutoRepeat PRO', `Cortando ${analysis.badTakeCount} erro(s) na timeline...`, 78);
      const cutMutation = await ctx.safety.mutate(
        'timeline.editClips',
        {
          sequenceName: args.sequenceName,
          operations: [{ action: 'batch_keep_ranges', keepRanges: analysis.keepRanges, ripple: true }]
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          dryRunSummary: `Would remove ${analysis.badTakeCount} bad take(s) (${analysis.removedSeconds}s) preserving only clean final takes.`,
          dryRunPlan: analysis,
          requiredCapability: 'sequence.razor'
        }
      );

      let fadeMutation = null;
      if (args.applyMicroCrossfades && !args.dryRun && cutMutation.status !== 'failed') {
        fadeMutation = await ctx.safety.mutate(
          'audio.applyMicroCrossfades',
          { sequenceName: args.sequenceName, trackIndex: 0, durationFrames: args.crossfadeFrames },
          { requiredCapability: 'transitions.write' }
        );
      }

      let styleCheckpointPath: string | null = null;
      if (args.saveStyleCheckpoint && !args.dryRun && cutMutation.status !== 'failed') {
        try {
          const snapRes = await ctx.hub.call(
            'sequence.styleSnapshot',
            { sequenceName: args.sequenceName },
            { requiredCapability: 'sequence.read', timeoutMs: 8000 }
          );
          if (snapRes.ok && typeof snapRes.data === 'object' && snapRes.data !== null) {
            const snap = snapRes.data as Record<string, unknown>;
            const seqNm = String(snap.sequenceName ?? args.sequenceName ?? 'active_sequence');
            styleCheckpointPath = ctx.styleProfiles.saveCheckpoint(seqNm, snap);
          }
        } catch {
          // Non-blocking checkpoint save
        }
      }

      ctx.hub.emitProgress('AutoRepeat PRO', 'Limpeza de takes concluída', 100, false);
      return jsonResponse(
        {
          analysis,
          appliedPaddingSec: { before: effPadBefore, after: effPadAfter },
          timelineMutation: cutMutation,
          microCrossfades: fadeMutation,
          styleCheckpointPath
        },
        cutMutation.status === 'failed'
      );
    }
  });

  registry.register({
    name: 'ai_smart_reframe',
    description:
      'Smart Reframe (AutoResize 16:9 -> 9:16 / 1:1 / 4:5): tracks primary face (YuNet) or salient motion with full-frame fill (zero black bars) and scene-cut snapping, supports 2-speaker podcast Split-Screen (layout="auto"|"split_screen"), and optionally clones sequence + injects keyframes across all clips in Premiere.',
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
          topPanel: { cropBottomPct: number; keyframes: Array<{ timeSec: number; positionNormalized: [number, number]; interpolation: string }> };
          bottomPanel: { cropTopPct: number; keyframes: Array<{ timeSec: number; positionNormalized: [number, number]; interpolation: string }> };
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
      return jsonResponse({
        targetSequence: targetSeqName,
        resolvedLayout: trackResult.resolvedLayout ?? 'single',
        twoFaceRatio: trackResult.twoFaceRatio ?? 0,
        reframe: {
          scalePercent: trackResult.scalePercent,
          keyframeCount: trackResult.keyframes.length
        },
        reframeMutation
      }, reframeMutation.status === 'failed');
    }
  });

  registry.register({
    name: 'ai_generate_animated_captions',
    description:
      'AutoCaptions: turns transcriptPath (zero-token), filePath, or words into animated captions (hormozi_pop, karaoke_highlight, box_bounce, minimal_editorial, cinema_fade) with Brand Kit integration, custom font/hex colors/marginV, .srt, .ass, and transparent alpha .mov overlay.',
    profile: 'core',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      words: z
        .array(
          z.object({
            word: z.string(),
            startSec: z.number().min(0),
            endSec: z.number().min(0)
          })
        )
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

  registry.register({
    name: 'ai_find_viral_clips',
    description:
      'AutoViral: analyzes transcriptPath (zero-token), segments, or filePath to rank the best short-form viral clip candidates (20-65s).',
    profile: 'core',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      segments: z
        .array(
          z.object({
            startSec: z.number().min(0),
            endSec: z.number().min(0),
            text: z.string()
          })
        )
        .optional(),
      minDurationSec: z.number().min(5).max(120).default(20),
      maxDurationSec: z.number().min(10).max(180).default(65),
      topK: z.number().int().min(1).max(20).default(5),
      modelSize: z.string().default('small'),
      language: z.string().optional()
    }),
    handler: async (args, ctx) => {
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
  });

  registry.register({
    name: 'ai_suggest_broll_slots',
    description:
      'AutoB-Roll: analyzes transcriptPath/segments/filePath to find B-roll slots with clean keywords, matches local B-roll folders (localLibraryDirs / PREMIERE_STUDIO_BROLL_DIR) or free stock APIs (Pexels / Pixabay), and with applyToTimeline=true auto-imports, scales-to-fill, adds Cross Dissolve, inserts clips onto V2 protecting audio, and optionally adds subtle AutoSFX on A3.',
    profile: 'standard',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      segments: z
        .array(
          z.object({
            startSec: z.number().min(0),
            endSec: z.number().min(0),
            text: z.string()
          })
        )
        .optional(),
      brandKitId: z.string().optional(),
      intervalSec: z.number().min(3).max(30).default(7),
      slotDurationSec: z.number().min(1.2).max(15).default(3.5),
      maxSlots: z.number().int().min(1).max(40).default(10),
      localLibraryDirs: z.array(z.string()).optional(),
      stockProvider: z.enum(['none', 'pexels', 'pixabay', 'auto']).default('auto'),
      pexelsApiKey: z.string().optional(),
      pixabayApiKey: z.string().optional(),
      orientation: z.enum(['auto', 'landscape', 'portrait', 'square']).default('auto'),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      customQueries: z.array(z.string()).optional(),
      applyToTimeline: z.boolean().default(false),
      videoTrackIndex: z.number().int().min(1).default(1),
      targetBin: z.string().default('03_BROLL'),
      scaleToFill: z.boolean().default(true),
      crossDissolveFrames: z.number().int().min(0).max(30).default(6),
      autoSfx: z.boolean().default(false),
      sfxType: z.enum(['whoosh', 'pop', 'subtle_click', 'riser']).default('whoosh'),
      sfxDirs: z.array(z.string()).optional(),
      sfxGainDb: z.number().min(-48).max(6).optional(),
      sfxAudioTrackIndex: z.number().int().min(1).default(2),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false),
      language: z.string().optional(),
      modelSize: z.string().default('small')
    }),
    handler: async (args, ctx) => {
      const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
      const effDirs = [...(args.localLibraryDirs ?? []), ...(kit?.editingDefaults?.brollDirs ?? [])];
      const effSfxDirs = [...(args.sfxDirs ?? []), ...(kit?.editingDefaults?.sfxDirs ?? [])];
      const effSfxGain = args.sfxGainDb ?? kit?.editingDefaults?.sfxGainDb ?? -18;

      let transcriptPath = args.transcriptPath;
      if (!transcriptPath && (!args.segments || args.segments.length === 0) && args.filePath) {
        ctx.hub.emitProgress('AutoB-Roll', 'Transcrevendo fala...', 20);
        const tr = await ctx.media.call<{ transcriptPath: string }>(
          'media.transcribe',
          { filePath: args.filePath, modelSize: args.modelSize, language: args.language },
          600_000
        );
        transcriptPath = tr.transcriptPath;
      }
      if (!transcriptPath && (!args.segments || args.segments.length === 0)) {
        return jsonResponse({ error: 'Provide transcriptPath, segments, or filePath.' }, true);
      }

      let resolvedOrientation = args.orientation;
      if (resolvedOrientation === 'auto') {
        resolvedOrientation = 'landscape';
        try {
          const seqRes = await ctx.hub.call(
            'sequence.inspect',
            { sequenceName: args.sequenceName, includeComponents: false },
            { requiredCapability: 'sequence.read', timeoutMs: 3000 }
          );
          if (seqRes.ok && typeof seqRes.data === 'object' && seqRes.data !== null) {
            const d = seqRes.data as { width?: number; height?: number };
            if (d.width && d.height) {
              resolvedOrientation = d.height > d.width ? 'portrait' : d.height === d.width ? 'square' : 'landscape';
            }
          }
        } catch {
          // Offline B-roll planning falls back to landscape
        }
      }

      ctx.hub.emitProgress('AutoB-Roll', 'Buscando B-Rolls locais/stock...', 50);
      const plan = await ctx.media.call<{
        slotCount: number;
        matchedCount: number;
        unmatchedCount: number;
        localAssetsIndexed?: number;
        stockStatus: string;
        slots: Array<{
          index: number;
          startSec: number;
          endSec: number;
          durationSec: number;
          contextText: string;
          suggestedKeywords: string[];
          searchQuery: string;
          matchSource: string;
          filePath: string | null;
          sourceWidth: number | null;
          sourceHeight: number | null;
          mediaDurationSec: number | null;
          note?: string;
        }>;
      }>('media.plan_and_fetch_broll', {
        ...(args.segments ? { segments: args.segments } : { transcriptPath }),
        intervalSec: args.intervalSec,
        slotDurationSec: args.slotDurationSec,
        maxSlots: args.maxSlots,
        localLibraryDirs: effDirs,
        stockProvider: args.stockProvider,
        orientation: resolvedOrientation,
        pexelsApiKey: args.pexelsApiKey,
        pixabayApiKey: args.pixabayApiKey,
        startSec: args.startSec,
        endSec: args.endSec,
        customQueries: args.customQueries
      }, 180_000);

      if (!args.applyToTimeline) {
        ctx.hub.emitProgress('AutoB-Roll', 'Plano pronto', 100, false);
        return jsonResponse(plan);
      }

      const matched = plan.slots.filter((s) => Boolean(s.filePath));
      if (matched.length === 0) {
        ctx.hub.emitProgress('AutoB-Roll', 'Nenhum B-Roll encontrado', 100, false);
        return jsonResponse({
          status: 'not_applied',
          reason: 'No local B-roll assets matched and no stock footage was fetched.',
          hint: 'Pass localLibraryDirs, set PREMIERE_STUDIO_BROLL_DIR, or configure PEXELS_API_KEY / PIXABAY_API_KEY.',
          plan
        });
      }

      ctx.hub.emitProgress('AutoB-Roll', `Inserindo ${matched.length} B-Roll(s) em V${args.videoTrackIndex + 1}...`, 80);
      const insertMutation = await ctx.safety.mutate(
        'timeline.insertBrollBatch',
        {
          sequenceName: args.sequenceName,
          videoTrackIndex: args.videoTrackIndex,
          targetBin: args.targetBin,
          scaleToFill: args.scaleToFill,
          crossDissolveFrames: args.crossDissolveFrames,
          placements: matched.map((m) => ({
            filePath: m.filePath,
            timeSec: m.startSec,
            durationSec: m.durationSec,
            sourceWidth: m.sourceWidth,
            sourceHeight: m.sourceHeight
          }))
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          dryRunSummary: `Would import & place ${matched.length} B-roll clip(s) into bin '${args.targetBin}' on V${args.videoTrackIndex + 1}.`,
          dryRunPlan: { matchedCount: matched.length, placements: matched },
          requiredCapability: 'sequence.edit'
        }
      );

      let sfxMutation = null;
      if (args.autoSfx && !args.dryRun && insertMutation.status !== 'failed') {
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
            placements: matched.map((m) => ({ filePath: sfx.filePath, timeSec: m.startSec }))
          },
          { requiredCapability: 'sequence.edit' }
        );
      }

      ctx.hub.emitProgress('AutoB-Roll', 'AutoB-Roll concluído', 100, false);
      return jsonResponse({ plan, timelineMutation: insertMutation, sfxMutation }, insertMutation.status === 'failed');
    }
  });

  registry.register({
    name: 'ai_inspect_frames',
    description:
      'Visual QC Eyes: extracts video frames at specific timestamps (composed into a single labeled contactSheet by default to save image tokens) for visual inspection of framing, Lumetri color, and captions.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().min(1),
      timestampsSec: z.array(z.number().min(0)).min(1).max(8),
      maxWidth: z.number().int().min(240).max(1920).default(768),
      drawSafeZones: z.boolean().default(false),
      contactSheet: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
      const extracted = await ctx.media.call<{
        filePath: string;
        frames: Array<{
          timestampSec: number;
          isContactSheet?: boolean;
          width: number;
          height: number;
          mimeType: string;
          filePath: string;
          base64: string;
        }>;
      }>('media.extract_frames', args);

      const content: McpContentBlock[] = [
        {
          type: 'text',
          text: JSON.stringify(
            {
              filePath: extracted.filePath,
              frameCount: extracted.frames.length,
              frames: extracted.frames.map((f) => ({
                timestampSec: f.timestampSec,
                isContactSheet: Boolean(f.isContactSheet),
                width: f.width,
                height: f.height,
                filePath: f.filePath
              }))
            },
            null,
            2
          )
        }
      ];

      for (const frame of extracted.frames) {
        content.push({
          type: 'image',
          data: frame.base64,
          mimeType: frame.mimeType
        });
      }

      return { content };
    }
  });

  registry.register({
    name: 'ai_preprocess_video',
    description:
      'Auto-Briefing Pre-Processor: probes media, measures EBU R128 loudness, maps silences (cached keepRanges), extracts a fast topic summary & keywords, and checks sequence alignment.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().optional(),
      sequenceName: z.string().optional(),
      includeTopicSample: z.boolean().default(true),
      language: z.string().optional()
    }),
    handler: async (args, ctx) => {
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

      // Keep response compact: return summary + preprocessPath (omit large keepRanges array)
      const { keepRanges: _omitRanges, ...summary } = res;
      return jsonResponse(summary);
    }
  });

  registry.register({
    name: 'ai_remove_fillers',
    description:
      'AutoFiller + Micro-Crossfades: detects PT-BR/EN speech fillers (ééé, hã, tipo, né, um, uh) from transcriptPath/filePath and optionally cuts them with anti-click Constant Power audio crossfades.',
    profile: 'core',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      words: z
        .array(
          z.object({
            word: z.string(),
            startSec: z.number().min(0),
            endSec: z.number().min(0)
          })
        )
        .optional(),
      customFillers: z.array(z.string()).optional(),
      durationSec: z.number().min(0).optional(),
      applyToTimeline: z.boolean().default(false),
      applyMicroCrossfades: z.boolean().default(true),
      crossfadeFrames: z.number().int().min(1).max(15).default(3),
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false),
      language: z.string().optional()
    }),
    handler: async (args, ctx) => {
      let transcriptPath = args.transcriptPath;
      if (!transcriptPath && !args.words && args.filePath) {
        const tr = await ctx.media.call<{ transcriptPath: string }>(
          'media.transcribe',
          { filePath: args.filePath, language: args.language },
          600_000
        );
        transcriptPath = tr.transcriptPath;
      }
      if (!transcriptPath && !args.words) {
        return jsonResponse({ error: 'Provide transcriptPath, words, or filePath.' }, true);
      }

      const fillerRes = await ctx.media.call<{
        fillerCount: number;
        fillers: Array<{ word: string; startSec: number; endSec: number }>;
        keepRanges: Array<{ startSec: number; endSec: number }>;
        removedSeconds: number;
      }>('media.detect_filler_words', {
        ...(args.words ? { words: args.words } : { transcriptPath }),
        customFillers: args.customFillers,
        durationSec: args.durationSec
      });

      if (!args.applyToTimeline || fillerRes.keepRanges.length === 0) {
        return jsonResponse(fillerRes);
      }

      const cutMutation = await ctx.safety.mutate(
        'timeline.editClips',
        {
          sequenceName: args.sequenceName,
          operations: [{ action: 'batch_keep_ranges', keepRanges: fillerRes.keepRanges, ripple: true }]
        },
        {
          sequenceName: args.sequenceName,
          autoBackup: args.autoBackup,
          dryRun: args.dryRun,
          dryRunSummary: `Would remove ${fillerRes.fillerCount} filler words (${fillerRes.removedSeconds}s) with micro-crossfades.`,
          dryRunPlan: fillerRes,
          requiredCapability: 'sequence.razor'
        }
      );

      let fadeMutation = null;
      if (args.applyMicroCrossfades && !args.dryRun && cutMutation.status !== 'failed') {
        fadeMutation = await ctx.safety.mutate(
          'audio.applyMicroCrossfades',
          { sequenceName: args.sequenceName, trackIndex: 0, durationFrames: args.crossfadeFrames },
          { requiredCapability: 'transitions.write' }
        );
      }

      return jsonResponse(
        { fillers: fillerRes, timelineMutation: cutMutation, microCrossfades: fadeMutation },
        cutMutation.status === 'failed'
      );
    }
  });

  registry.register({
    name: 'ai_build_viral_package',
    description:
      'OpusClip-style pipeline: phase="discover" checks cost estimate and ranks viral clip candidates; phase="assemble" creates 9:16 sequences with Smart Reframe, Animated Captions, AutoZoom, and -14 LUFS check for approved clips.',
    profile: 'core',
    inputSchema: z.object({
      phase: z.enum(['discover', 'assemble']).default('discover'),
      filePath: z.string().min(1),
      transcriptPath: z.string().optional(),
      topK: z.number().int().min(1).max(10).default(5),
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
      language: z.string().default('pt')
    }),
    handler: async (args, ctx) => {
      if (args.phase === 'discover') {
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
          topK: args.topK
        });
        return jsonResponse({ phase: 'discover', transcriptPath, costEstimate, candidates });
      }

      // phase === 'assemble'
      if (!args.approvedClips || args.approvedClips.length === 0) {
        return jsonResponse({ error: 'Provide approvedClips[] for phase="assemble".' }, true);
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
            operations: [{ action: 'batch_keep_ranges', keepRanges: [{ startSec: clip.startSec, endSec: clip.endSec }], ripple: true }]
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
                { timeSec: 0.35, value: Number((reframe.scalePercent * 1.12).toFixed(2)), interpolation: 'ease_in_out' },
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

  registry.register({
    name: 'ai_assemble_stringout',
    description:
      'Eddie AI / Descript text-based stringout: selects transcript segments matching topicKeywords, supports moving a strong hookRange to the opening and removing excludeRanges or custom orderedRanges, and optionally generates/imports a Premiere xmeml v4 sequence (dryRun=true by default).',
    profile: 'standard',
    inputSchema: z.object({
      mediaPath: z.string().min(1),
      transcriptPath: z.string().min(1),
      topicKeywords: z.array(z.string()).default([]),
      targetDurationSec: z.number().min(10).max(1800).default(90),
      hookRange: TimeRangeSchema.optional(),
      excludeRanges: z.array(TimeRangeSchema).optional(),
      orderedRanges: z.array(TimeRangeSchema).optional(),
      sequenceName: z.string().default('AI_Stringout'),
      importToProject: z.boolean().default(true),
      dryRun: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
      const plan = await ctx.media.call<{
        selectedCount: number;
        totalDurationSec: number;
        keepRanges: Array<{ startSec: number; endSec: number }>;
        selectedSegments: Array<{ startSec: number; endSec: number; text: string }>;
      }>('media.build_stringout_plan', {
        transcriptPath: args.transcriptPath,
        topicKeywords: args.topicKeywords,
        targetDurationSec: args.targetDurationSec,
        hookRange: args.hookRange,
        excludeRanges: args.excludeRanges,
        orderedRanges: args.orderedRanges
      });

      if (args.dryRun || plan.keepRanges.length === 0) {
        return jsonResponse({ status: 'not_applied', backend: 'dry-run', plan });
      }

      const xmlRes = await ctx.media.call<{ xmlPath: string }>('media.generate_fcpxml', {
        mediaPath: args.mediaPath,
        keepRanges: plan.keepRanges,
        sequenceName: args.sequenceName
      });

      let importMutation = null;
      if (args.importToProject) {
        importMutation = await ctx.safety.mutate(
          'project.importFcpxml',
          { xmlPath: xmlRes.xmlPath, targetBin: 'AI_Sequences' },
          { requiredCapability: 'project.write' }
        );
      }

      return jsonResponse({ status: 'verified', plan, xml: xmlRes, importMutation });
    }
  });

  registry.register({
    name: 'ai_build_publish_package',
    description:
      'Publish Package: selects the sharpest/expressive Thumbnail frames via OpenCV+YuNet, builds timestamped YouTube chapters (optionally placing markers on the Premiere timeline), suggests titles & hashtags, and saves an ENTREGA_<slug>.md report + thumbnail contact sheet.',
    profile: 'core',
    inputSchema: z.object({
      filePath: z.string().min(1),
      transcriptPath: z.string().optional(),
      titleHint: z.string().optional(),
      targetChapters: z.number().int().min(2).max(20).default(6),
      thumbnailCount: z.number().int().min(1).max(6).default(3),
      addChapterMarkers: z.boolean().default(true),
      sequenceName: z.string().optional(),
      outputDir: z.string().optional()
    }),
    handler: async (args, ctx) => {
      ctx.hub.emitProgress('Publish Package', 'Selecionando thumbnails e gerando capítulos...', 35);
      const pkg = await ctx.media.call<{
        reportPath: string;
        contactSheetPath: string | null;
        contactSheetBase64: string | null;
        thumbnails: Array<{ index: number; timeSec: number; timestamp: string; score: number; hasFace: boolean; filePath: string }>;
        chapters: Array<{ timeSec: number; timestamp: string; title: string }>;
        youtubeChaptersText: string;
        titleSuggestions: string[];
        hashtags: string[];
      }>('media.build_publish_package', {
        filePath: args.filePath,
        transcriptPath: args.transcriptPath,
        titleHint: args.titleHint,
        targetChapters: args.targetChapters,
        thumbnailCount: args.thumbnailCount,
        outputDir: args.outputDir
      }, 180_000);

      let markerMutation = null;
      if (args.addChapterMarkers && pkg.chapters.length > 0) {
        try {
          markerMutation = await ctx.safety.mutate(
            'timeline.manageMarkers',
            {
              sequenceName: args.sequenceName,
              action: 'create',
              markers: pkg.chapters.map((ch) => ({
                timeSec: ch.timeSec,
                durationSec: 0,
                name: ch.title,
                comments: `Capítulo YouTube (${ch.timestamp})`,
                colorIndex: 2
              }))
            },
            { requiredCapability: 'markers.write' }
          );
        } catch {
          markerMutation = { status: 'not_applied', note: 'Premiere offline or no active sequence.' };
        }
      }

      ctx.hub.emitProgress('Publish Package', 'Pacote de entrega pronto', 100, false);
      const { contactSheetBase64: sheetB64, ...summary } = pkg;
      const content: McpContentBlock[] = [
        {
          type: 'text',
          text: JSON.stringify({ ...summary, markerMutation }, null, 2)
        }
      ];
      if (sheetB64) {
        content.push({ type: 'image', data: sheetB64, mimeType: 'image/jpeg' });
      }
      return { content };
    }
  });

  registry.register({
    name: 'ai_technical_qc',
    description:
      'Pre-Delivery Technical QC: audits Premiere timeline for gaps, flash frames, disabled clips, and muted tracks, plus FFmpeg blackdetect and EBU R128 True Peak / LUFS verification.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      filePath: z.string().optional(),
      targetLufs: z.number().min(-30).max(-6).default(-14),
      minClipFrames: z.number().int().min(1).max(15).default(3)
    }),
    handler: async (args, ctx) => {
      const auditRes = await ctx.hub.call(
        'sequence.technicalAudit',
        { sequenceName: args.sequenceName, minClipFrames: args.minClipFrames },
        { requiredCapability: 'sequence.read' }
      );

      let mediaPath = args.filePath;
      if (!mediaPath && auditRes.ok) {
        const seqRes = await ctx.hub.call(
          'sequence.inspect',
          { sequenceName: args.sequenceName, includeComponents: false },
          { requiredCapability: 'sequence.read' }
        );
        if (seqRes.ok && typeof seqRes.data === 'object' && seqRes.data !== null) {
          const d = seqRes.data as { videoTracks?: Array<{ clips?: Array<{ mediaPath?: string }> }> };
          mediaPath = d.videoTracks?.flatMap((t) => t.clips ?? []).find((c) => c.mediaPath)?.mediaPath;
        }
      }

      let blackFrames = null;
      let loudness = null;
      const warnings: string[] = [];
      if (mediaPath) {
        blackFrames = await ctx.media.call<{ blackSegmentCount: number; blackSegments: unknown[] }>(
          'media.detect_black_frames',
          { filePath: mediaPath }
        );
        loudness = await ctx.media.call<{
          integratedLufs: number;
          truePeakDbtp: number;
          recommendedGainDb: number;
        }>('media.analyze_loudness', { filePath: mediaPath, targetLufs: args.targetLufs });

        if (loudness.truePeakDbtp > -1.0) {
          warnings.push(`True Peak alto (${loudness.truePeakDbtp} dBTP > -1.0 dBTP). Risco de clipagem.`);
        }
        if (Math.abs(loudness.recommendedGainDb) > 2.0) {
          warnings.push(`Loudness fora da meta (${loudness.integratedLufs} LUFS vs ${args.targetLufs} LUFS).`);
        }
        if (blackFrames.blackSegmentCount > 0) {
          warnings.push(`${blackFrames.blackSegmentCount} segmento(s) com quadros pretos detectados na mídia.`);
        }
      }

      return jsonResponse({
        timelineAudit: auditRes.ok ? auditRes.data : auditRes.error,
        blackFrames,
        loudness,
        warnings
      });
    }
  });

  registry.register({
    name: 'ai_style_learn',
    description:
      'Style Learning Engine (Level 1 + Level 2): action="extract_dna" learns pacing, zoom, B-roll, audio, and Lumetri patterns from a finished sequence; action="save_checkpoint" saves an AI baseline snapshot before manual edits; action="learn_from_diff" diffs manual edits vs baseline and updates the style profile; action="record_rule" stores subjective user rules; action="apply_to_brand_kit" syncs learned defaults into a Brand Kit.',
    profile: 'core',
    inputSchema: z.object({
      action: z
        .enum([
          'extract_dna',
          'save_checkpoint',
          'learn_from_diff',
          'record_rule',
          'get_profile',
          'list_profiles',
          'apply_to_brand_kit'
        ])
        .default('extract_dna'),
      profileId: z.string().default('default-user-style'),
      profileName: z.string().optional(),
      format: z.enum(['youtube', 'reels', 'podcast', 'vsl', 'general']).default('general'),
      sequenceName: z.string().optional(),
      beforeSequenceName: z.string().optional(),
      transcriptPath: z.string().optional(),
      userNotes: z.string().optional(),
      rule: z.string().optional(),
      ruleCategory: z
        .enum(['pacing', 'zoom', 'broll', 'audio', 'color', 'captions', 'narrative'])
        .default('narrative'),
      ruleReason: z.string().optional(),
      brandKitId: z.string().optional(),
      brandKitName: z.string().optional(),
      scope: z.enum(['local', 'repo']).default('local'),
      snapshot: z.record(z.unknown()).optional(),
      beforeSnapshot: z.record(z.unknown()).optional(),
      afterSnapshot: z.record(z.unknown()).optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list_profiles') {
        const profiles = ctx.styleProfiles.list().map((p) => ({
          id: p.id,
          name: p.name,
          format: p.format,
          samplesAnalyzed: p.samplesAnalyzed,
          diffSessionsLearned: p.diffSessionsLearned,
          confidence: p.confidence,
          ruleCount: p.learnedRules.length,
          updatedAt: p.updatedAt
        }));
        return jsonResponse({ profileCount: profiles.length, profiles });
      }

      if (args.action === 'get_profile') {
        const prof = ctx.styleProfiles.get(args.profileId);
        if (!prof) {
          return jsonResponse({ error: `Style profile not found: ${args.profileId}` }, true);
        }
        return jsonResponse({ profile: prof });
      }

      if (args.action === 'record_rule') {
        if (!args.rule || !args.rule.trim()) {
          return jsonResponse({ error: 'rule text is required for action="record_rule".' }, true);
        }
        const now = new Date().toISOString();
        const existing = ctx.styleProfiles.get(args.profileId) ?? {
          id: args.profileId,
          name: args.profileName ?? 'Meu Estilo Padrão',
          format: args.format,
          samplesAnalyzed: 0,
          diffSessionsLearned: 0,
          confidence: 0.15,
          pacing: {
            avgClipDurationSec: 0,
            hookAvgClipDurationSec: 0,
            estimatedCutPaddingSec: 0.08,
            minSilenceCutSec: 0.45,
            removedFillerRatio: 0,
            pullsOpeningHook: false
          },
          motion: {
            preferredZoomPattern: 'punch_in_out' as const,
            avgZoomBoostPct: 0,
            zoomFrequencySec: 0,
            usesKeyframedScale: false
          },
          broll: { usesBroll: false, brollFrequencySec: 0, avgBrollDurationSec: 0, brollCoveragePct: 0 },
          audio: {
            voiceAvgGainDb: 0,
            musicAvgGainDb: null,
            musicUsesDucking: false,
            sfxAvgGainDb: null,
            sfxFrequencySec: null
          },
          color: {},
          learnedRules: [],
          history: [],
          updatedAt: now,
          builtIn: false
        };
        const ruleId = `user_${Date.now()}`;
        const updated = ctx.styleProfiles.save(
          {
            ...existing,
            learnedRules: [
              {
                id: ruleId,
                category: args.ruleCategory,
                rule: args.rule.trim(),
                reason: args.ruleReason,
                weight: 2.5,
                source: 'user' as const,
                updatedAt: now
              },
              ...existing.learnedRules
            ].slice(0, 15),
            history: [
              ...existing.history,
              {
                timestamp: now,
                kind: 'record_rule' as const,
                sequenceName: args.sequenceName ?? 'manual',
                summary: `Regra adicionada (${args.ruleCategory}): ${args.rule.trim()}`
              }
            ].slice(-20),
            updatedAt: now
          },
          args.scope
        );
        return jsonResponse({ status: 'verified', profile: updated });
      }

      if (args.action === 'apply_to_brand_kit') {
        const prof = ctx.styleProfiles.get(args.profileId);
        if (!prof) {
          return jsonResponse({ error: `Style profile not found: ${args.profileId}` }, true);
        }
        const kitId = args.brandKitId ?? `style-${prof.id}`;
        const existingKit = ctx.brandKits.get(kitId);
        const mappedZoomPattern =
          prof.motion.preferredZoomPattern === 'static' ? 'punch_in_out' : prof.motion.preferredZoomPattern;
        const savedKit = ctx.brandKits.save(
          {
            id: kitId,
            name: args.brandKitName ?? existingKit?.name ?? `${prof.name} (Aprendido)`,
            description:
              existingKit?.description ??
              `Perfil gerado automaticamente do Style DNA '${prof.id}' (confiança ${prof.confidence}).`,
            targetAspect: existingKit?.targetAspect ?? (prof.format === 'reels' || prof.format === 'vsl' ? '9:16' : '16:9'),
            captionStyle: existingKit?.captionStyle ?? (prof.format === 'youtube' ? 'minimal_editorial' : 'hormozi_pop'),
            autoEmoji: existingKit?.autoEmoji ?? prof.format === 'reels',
            uppercase: existingKit?.uppercase ?? prof.format !== 'youtube',
            targetLufs: existingKit?.targetLufs ?? (prof.format === 'podcast' ? -16 : -14),
            bins: existingKit?.bins ?? ['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS'],
            lumetri: prof.color.lumetriAvg ?? existingKit?.lumetri,
            glossary: existingKit?.glossary ?? [],
            captionConfig: existingKit?.captionConfig,
            editingDefaults: {
              ...(existingKit?.editingDefaults ?? {}),
              minSilenceSec: Number(Math.max(0.15, Math.min(2.0, prof.pacing.minSilenceCutSec)).toFixed(2)),
              autoZoomPattern: mappedZoomPattern,
              ...(prof.motion.zoomFrequencySec >= 2 ? { autoZoomIntervalSec: Math.round(prof.motion.zoomFrequencySec) } : {}),
              ...(prof.motion.avgZoomBoostPct >= 2 ? { autoZoomBoostPct: Math.round(prof.motion.avgZoomBoostPct) } : {}),
              ...(prof.broll.brollFrequencySec >= 3 ? { brollIntervalSec: Math.round(prof.broll.brollFrequencySec) } : {}),
              ...(prof.audio.sfxAvgGainDb !== null ? { sfxGainDb: prof.audio.sfxAvgGainDb } : {})
            },
            exportNotes: existingKit?.exportNotes
          },
          args.scope
        );
        return jsonResponse({ status: 'verified', styleProfileId: prof.id, brandKit: savedKit });
      }

      const fetchSnapshot = async (seqName?: string): Promise<Record<string, unknown>> => {
        const res = await ctx.hub.call(
          'sequence.styleSnapshot',
          { sequenceName: seqName },
          { requiredCapability: 'sequence.read', timeoutMs: 15_000 }
        );
        if (!res.ok || typeof res.data !== 'object' || res.data === null) {
          throw new Error(res.error?.message ?? 'Failed to capture sequence.styleSnapshot from Premiere.');
        }
        return res.data as Record<string, unknown>;
      };

      if (args.action === 'save_checkpoint') {
        const snap = args.snapshot ?? (await fetchSnapshot(args.sequenceName));
        const seqName = String(snap.sequenceName ?? args.sequenceName ?? 'active_sequence');
        const checkpointPath = ctx.styleProfiles.saveCheckpoint(seqName, snap);
        return jsonResponse({ status: 'verified', sequenceName: seqName, checkpointPath });
      }

      if (args.action === 'learn_from_diff') {
        ctx.hub.emitProgress('Style Learn', 'Comparando ajustes manuais vs baseline...', 30);
        const afterSnap = args.afterSnapshot ?? (await fetchSnapshot(args.sequenceName));
        const seqName = String(afterSnap.sequenceName ?? args.sequenceName ?? 'active_sequence');
        let beforeSnap = args.beforeSnapshot;
        if (!beforeSnap && args.beforeSequenceName) {
          beforeSnap = await fetchSnapshot(args.beforeSequenceName);
        }
        if (!beforeSnap) {
          beforeSnap = ctx.styleProfiles.loadCheckpoint(seqName)?.snapshot;
        }
        if (!beforeSnap) {
          return jsonResponse(
            {
              error: `No baseline checkpoint found for '${seqName}'. Run save_checkpoint before manual edits or provide beforeSequenceName/beforeSnapshot.`
            },
            true
          );
        }

        const diffRes = await ctx.media.call<{ afterDna: Record<string, unknown>; deltas: Record<string, unknown>; learnedRules: unknown[]; summary: string }>(
          'media.diff_style_snapshots',
          {
            beforeSnapshot: beforeSnap,
            afterSnapshot: afterSnap,
            userNotes: args.userNotes
          }
        );

        const existing = ctx.styleProfiles.get(args.profileId) ?? null;
        const merged = await ctx.media.call<StyleProfile>('media.merge_style_profile', {
          existing,
          newDna: diffRes.afterDna,
          diffResult: diffRes,
          profileMeta: {
            id: args.profileId,
            name: args.profileName ?? existing?.name ?? 'Meu Estilo Padrão',
            format: args.format ?? existing?.format ?? 'general'
          }
        });
        const saved = ctx.styleProfiles.save(merged, args.scope);
        ctx.hub.emitProgress('Style Learn', 'Aprendizado por diff atualizado', 100, false);
        return jsonResponse({
          status: 'verified',
          deltas: diffRes.deltas,
          summary: diffRes.summary,
          newlyLearnedRules: diffRes.learnedRules,
          profile: saved
        });
      }

      // action === 'extract_dna'
      ctx.hub.emitProgress('Style Learn', 'Extraindo DNA de edição da timeline...', 30);
      const snap = args.snapshot ?? (await fetchSnapshot(args.sequenceName));
      const dna = await ctx.media.call<Record<string, unknown>>('media.extract_style_dna', {
        snapshot: snap,
        transcriptPath: args.transcriptPath
      });
      const existing = ctx.styleProfiles.get(args.profileId) ?? null;
      const merged = await ctx.media.call<StyleProfile>('media.merge_style_profile', {
        existing,
        newDna: dna,
        profileMeta: {
          id: args.profileId,
          name: args.profileName ?? existing?.name ?? 'Meu Estilo Padrão',
          format: args.format ?? existing?.format ?? 'general'
        }
      });
      const saved = ctx.styleProfiles.save(merged, args.scope);
      ctx.hub.emitProgress('Style Learn', 'Style DNA salvo no perfil', 100, false);
      return jsonResponse({ status: 'verified', extractedDna: dna, profile: saved });
    }
  });
}

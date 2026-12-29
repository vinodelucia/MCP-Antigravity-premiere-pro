import fs from 'node:fs';
import { z } from 'zod';
import { TimeRangeSchema } from '../../contracts/tools.js';
import { jsonResponse, type ToolRegistry } from '../registry.js';
import { resolveInitialPrompt } from './helpers.js';

export function registerAiEditTools(registry: ToolRegistry): void {
  // 18. ai_transcribe
  registry.register({
    name: 'ai_transcribe',
    description:
      'Transcribes audio/video locally via faster-whisper (CUDA or CPU) with Brand Kit glossary/initialPrompt and persists transcriptPath + srtPath on disk. Compact metadata by default to save tokens.',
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
      const result = await ctx.media.call(
        'media.transcribe',
        {
          filePath: args.filePath,
          modelSize: args.modelSize,
          language: args.language,
          useCache: args.useCache,
          includeSegments: args.includeSegments,
          includeWords: args.includeWords,
          includeSrt: args.includeSrt,
          initialPrompt
        },
        600_000
      );
      ctx.hub.emitProgress('Whisper', 'Transcrição concluída', 100, false);
      return jsonResponse(result);
    }
  });

  // 19. ai_rough_cut
  registry.register({
    name: 'ai_rough_cut',
    description:
      'AutoCut Suite (1-Shot): "cut_by_phrase" trims sequence to exact startPhrase..endPhrase; "detect_silences" runs AutoSilence; "remove_fillers" removes speech fillers with anti-click micro-crossfades; "detect_bad_takes" runs AutoRepeat PRO (2-5+ takes, retake cues, stutters) with learned padding + Style Checkpoint.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['cut_by_phrase', 'detect_silences', 'remove_fillers', 'detect_bad_takes']),
      filePath: z.string().optional(),
      transcriptPath: z.string().optional(),
      preprocessPath: z.string().optional(),
      sequenceName: z.string().optional(),
      // cut_by_phrase
      approxStartSec: z.number().min(0).optional(),
      startPhrase: z.string().optional(),
      approxEndSec: z.number().min(0).optional(),
      endPhrase: z.string().optional(),
      windowPaddingSec: z.number().min(5).max(90).default(18),
      // silences
      thresholdDb: z.number().min(-70).max(-5).default(-35),
      minSilenceSec: z.number().min(0.1).max(10).default(0.45),
      paddingBeforeSec: z.number().min(0).max(1).optional(),
      paddingAfterSec: z.number().min(0).max(1).optional(),
      startSec: z.number().min(0).optional(),
      endSec: z.number().min(0).optional(),
      // fillers & bad takes
      segments: z
        .array(z.object({ startSec: z.number().min(0), endSec: z.number().min(0), text: z.string() }))
        .optional(),
      words: z
        .array(z.object({ word: z.string(), startSec: z.number().min(0), endSec: z.number().min(0) }))
        .optional(),
      customFillers: z.array(z.string()).optional(),
      similarityThreshold: z.number().min(0.2).max(0.95).default(0.5),
      maxGapSec: z.number().min(1).max(60).default(18),
      lookaheadSegments: z.number().int().min(1).max(12).default(4),
      customRetakeCues: z.array(z.string()).optional(),
      durationSec: z.number().min(0).optional(),
      // shared options
      brandKitId: z.string().optional(),
      styleProfileId: z.string().optional(),
      glossary: z.array(z.string()).optional(),
      initialPrompt: z.string().optional(),
      language: z.string().optional(),
      modelSize: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3-turbo']).default('small'),
      applyToTimeline: z.boolean().default(false),
      applyMicroCrossfades: z.boolean().default(true),
      crossfadeFrames: z.number().int().min(1).max(15).default(3),
      saveStyleCheckpoint: z.boolean().default(true),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'cut_by_phrase') {
        if (
          args.approxStartSec === undefined ||
          !args.startPhrase ||
          args.approxEndSec === undefined ||
          !args.endPhrase
        ) {
          return jsonResponse(
            { error: 'approxStartSec, startPhrase, approxEndSec, and endPhrase are required for action="cut_by_phrase".' },
            true
          );
        }
        let mediaPath = args.filePath;
        if (!mediaPath) {
          const seqRes = await ctx.hub.call(
            'sequence.inspect',
            { sequenceName: args.sequenceName, includeComponents: false },
            { requiredCapability: 'sequence.read' }
          );
          if (!seqRes.ok || typeof seqRes.data !== 'object' || seqRes.data === null) {
            return jsonResponse(
              { error: 'Could not inspect active sequence to resolve filePath.', details: seqRes.error },
              true
            );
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
            language: args.language ?? 'pt',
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
        ctx.hub.emitProgress('Corte por Frase', 'Concluído', 100, false);
        return jsonResponse({ boundaries: bounds, timelineMutation: mutation }, mutation.status === 'failed');
      }

      if (args.action === 'detect_silences') {
        if (!args.filePath && !args.preprocessPath) {
          return jsonResponse({ error: 'filePath or preprocessPath is required for action="detect_silences".' }, true);
        }
        let analysis: {
          silences?: Array<{ startSec: number; endSec: number; durationSec: number }>;
          keepRanges: Array<{ startSec: number; endSec: number }>;
          removedSeconds: number;
          fromPreprocessCache?: boolean;
        } | null = null;

        if (
          args.preprocessPath &&
          args.startSec === undefined &&
          args.endSec === undefined &&
          fs.existsSync(args.preprocessPath)
        ) {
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
          if (!args.filePath) {
            return jsonResponse({ error: 'filePath is required when preprocessPath cache is unavailable.' }, true);
          }
          analysis = await ctx.media.call<{
            silences: Array<{ startSec: number; endSec: number; durationSec: number }>;
            keepRanges: Array<{ startSec: number; endSec: number }>;
            removedSeconds: number;
          }>('media.detect_silences', {
            filePath: args.filePath,
            thresholdDb: args.thresholdDb,
            minSilenceSec: args.minSilenceSec,
            paddingBeforeSec: args.paddingBeforeSec ?? 0.08,
            paddingAfterSec: args.paddingAfterSec ?? 0.08,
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

      if (args.action === 'remove_fillers') {
        let transcriptPath = args.transcriptPath;
        if (!transcriptPath && !args.words && args.filePath) {
          const tr = await ctx.media.call<{ transcriptPath: string }>(
            'media.transcribe',
            {
              filePath: args.filePath,
              language: args.language,
              modelSize: args.modelSize,
              initialPrompt: resolveInitialPrompt(args, ctx)
            },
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

      // action === 'detect_bad_takes' (AutoRepeat PRO)
      let transcriptPath = args.transcriptPath;
      if (!transcriptPath && !args.segments && args.filePath) {
        ctx.hub.emitProgress('AutoRepeat PRO', 'Transcrevendo fala com timestamps...', 25);
        const tr = await ctx.media.call<{ transcriptPath: string }>(
          'media.transcribe',
          {
            filePath: args.filePath,
            modelSize: args.modelSize,
            language: args.language,
            initialPrompt: resolveInitialPrompt(args, ctx)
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
      const effPadAfter = args.paddingAfterSec ?? learnedPad ?? 0.1;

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

  // 20. ai_stringout
  registry.register({
    name: 'ai_stringout',
    description:
      'Text-based Stringout: selects transcript segments matching topicKeywords, supports moving a hookRange to opening and removing excludeRanges or custom orderedRanges, and optionally generates/imports a Premiere xmeml v4 sequence (dryRun=true by default).',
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

  // 21. ai_broll
  registry.register({
    name: 'ai_broll',
    description:
      'AutoB-Roll + AutoSFX: finds B-roll slots from transcriptPath/segments/filePath, matches local folders or free stock APIs (Pexels/Pixabay), and with applyToTimeline=true imports, scales-to-fill, adds Cross Dissolve onto V2 protecting audio, plus optional SFX on A3.',
    profile: 'standard',
    inputSchema: z.object({
      transcriptPath: z.string().optional(),
      filePath: z.string().optional(),
      segments: z
        .array(z.object({ startSec: z.number().min(0), endSec: z.number().min(0), text: z.string() }))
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
              resolvedOrientation =
                d.height > d.width ? 'portrait' : d.height === d.width ? 'square' : 'landscape';
            }
          }
        } catch {
          // Offline fallback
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
      }>(
        'media.plan_and_fetch_broll',
        {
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
        },
        180_000
      );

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
}

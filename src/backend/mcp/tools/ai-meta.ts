import { z } from 'zod';
import {
  AspectRatioPresetSchema,
  CaptionStyleSchema,
  CaptionVisualConfigSchema,
  EditingDefaultsSchema,
  LumetriSettingsSchema,
  type StyleProfile
} from '../../contracts/tools.js';
import { jsonResponse, type McpContentBlock, type ToolRegistry } from '../registry.js';

export function registerAiMetaTools(registry: ToolRegistry): void {
  // 25. ai_qc_and_publish
  registry.register({
    name: 'ai_qc_and_publish',
    description:
      'Visual QC, Technical QC & Publish Package: "inspect_frames" extracts contact-sheet frames with optional 9:16 safe-zones; "technical_qc" audits gaps, flash frames, black frames & LUFS/True Peak; "publish_package" picks best Thumbnail frames, generates YouTube chapters + timeline markers, titles, hashtags & ENTREGA.md.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['inspect_frames', 'technical_qc', 'publish_package']).default('technical_qc'),
      filePath: z.string().optional(),
      sequenceName: z.string().optional(),
      // inspect_frames
      timestampsSec: z.array(z.number().min(0)).min(1).max(8).optional(),
      maxWidth: z.number().int().min(240).max(1920).default(768),
      drawSafeZones: z.boolean().default(false),
      contactSheet: z.boolean().default(true),
      // technical_qc
      targetLufs: z.number().min(-30).max(-6).default(-14),
      minClipFrames: z.number().int().min(1).max(15).default(3),
      // publish_package
      transcriptPath: z.string().optional(),
      titleHint: z.string().optional(),
      targetChapters: z.number().int().min(2).max(20).default(6),
      thumbnailCount: z.number().int().min(1).max(6).default(3),
      addChapterMarkers: z.boolean().default(true),
      outputDir: z.string().optional()
    }),
    handler: async (args, ctx) => {
      if (args.action === 'inspect_frames') {
        if (!args.filePath || !args.timestampsSec || args.timestampsSec.length === 0) {
          return jsonResponse(
            { error: 'filePath and timestampsSec[] are required when action="inspect_frames".' },
            true
          );
        }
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
        }>('media.extract_frames', {
          filePath: args.filePath,
          timestampsSec: args.timestampsSec,
          maxWidth: args.maxWidth,
          drawSafeZones: args.drawSafeZones,
          contactSheet: args.contactSheet
        });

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

      if (args.action === 'publish_package') {
        if (!args.filePath) {
          return jsonResponse({ error: 'filePath is required when action="publish_package".' }, true);
        }
        ctx.hub.emitProgress('Publish Package', 'Selecionando thumbnails e gerando capítulos...', 35);
        const pkg = await ctx.media.call<{
          reportPath: string;
          contactSheetPath: string | null;
          contactSheetBase64: string | null;
          thumbnails: Array<{
            index: number;
            timeSec: number;
            timestamp: string;
            score: number;
            hasFace: boolean;
            filePath: string;
          }>;
          chapters: Array<{ timeSec: number; timestamp: string; title: string }>;
          youtubeChaptersText: string;
          titleSuggestions: string[];
          hashtags: string[];
        }>(
          'media.build_publish_package',
          {
            filePath: args.filePath,
            transcriptPath: args.transcriptPath,
            titleHint: args.titleHint,
            targetChapters: args.targetChapters,
            thumbnailCount: args.thumbnailCount,
            outputDir: args.outputDir
          },
          180_000
        );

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

      // action === 'technical_qc'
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

  // 26. ai_profile_and_style
  registry.register({
    name: 'ai_profile_and_style',
    description:
      'Portable Brand Kits & Style Learning Engine (DNA + Diff): kit_list/kit_get/kit_save/kit_delete/kit_apply_bins manage Git-ready Brand Kits; style_list/style_get/style_extract_dna/style_save_checkpoint/style_learn_from_diff/style_record_rule/style_apply_to_kit learn and apply the user editing style.',
    profile: 'core',
    inputSchema: z.object({
      action: z
        .enum([
          'kit_list',
          'kit_get',
          'kit_save',
          'kit_delete',
          'kit_apply_bins',
          'style_list',
          'style_get',
          'style_extract_dna',
          'style_save_checkpoint',
          'style_learn_from_diff',
          'style_record_rule',
          'style_apply_to_kit'
        ])
        .default('kit_list'),
      // Brand Kit fields
      id: z.string().optional(),
      name: z.string().optional(),
      description: z.string().optional(),
      targetAspect: AspectRatioPresetSchema.optional(),
      captionStyle: CaptionStyleSchema.optional(),
      autoEmoji: z.boolean().optional(),
      uppercase: z.boolean().optional(),
      targetLufs: z.number().min(-30).max(-6).optional(),
      bins: z.array(z.string()).optional(),
      lumetri: LumetriSettingsSchema.optional(),
      glossary: z.array(z.string()).optional(),
      captionConfig: CaptionVisualConfigSchema.optional(),
      editingDefaults: EditingDefaultsSchema.optional(),
      exportNotes: z.string().optional(),
      // Style Learning fields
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
      // --- Brand Kit actions ---
      if (args.action === 'kit_list') {
        return jsonResponse({ brandKits: ctx.brandKits.list() });
      }
      if (args.action === 'kit_get') {
        const kitId = args.id ?? args.brandKitId;
        if (!kitId) return jsonResponse({ error: 'id is required.' }, true);
        const kit = ctx.brandKits.get(kitId);
        return kit ? jsonResponse({ brandKit: kit }) : jsonResponse({ error: `Brand kit not found: ${kitId}` }, true);
      }
      if (args.action === 'kit_save') {
        const kitId = args.id ?? args.brandKitId;
        const kitName = args.name ?? args.brandKitName;
        if (!kitId || !kitName) {
          return jsonResponse({ error: 'id and name are required to save a brand kit.' }, true);
        }
        const saved = ctx.brandKits.save(
          {
            id: kitId,
            name: kitName,
            description: args.description ?? '',
            targetAspect: args.targetAspect ?? '9:16',
            captionStyle: args.captionStyle ?? 'hormozi_pop',
            autoEmoji: args.autoEmoji ?? true,
            uppercase: args.uppercase ?? true,
            targetLufs: args.targetLufs ?? -14,
            bins:
              args.bins ?? ['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS'],
            lumetri: args.lumetri,
            glossary: args.glossary ?? [],
            captionConfig: args.captionConfig,
            editingDefaults: args.editingDefaults,
            exportNotes: args.exportNotes
          },
          args.scope
        );
        return jsonResponse({ saved });
      }
      if (args.action === 'kit_delete') {
        const kitId = args.id ?? args.brandKitId;
        if (!kitId) return jsonResponse({ error: 'id is required.' }, true);
        return jsonResponse({ deleted: ctx.brandKits.delete(kitId), id: kitId });
      }
      if (args.action === 'kit_apply_bins') {
        const kitId = args.id ?? args.brandKitId;
        if (!kitId) return jsonResponse({ error: 'id is required to kit_apply_bins.' }, true);
        const kit = ctx.brandKits.get(kitId);
        if (!kit) return jsonResponse({ error: `Brand kit not found: ${kitId}` }, true);
        const binRes = await ctx.safety.mutate(
          'project.organizeBins',
          { bins: kit.bins },
          { requiredCapability: 'project.write' }
        );
        return jsonResponse({ brandKit: kit, binMutation: binRes }, binRes.status === 'failed');
      }

      // --- Style Learning actions ---
      if (args.action === 'style_list') {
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

      if (args.action === 'style_get') {
        const prof = ctx.styleProfiles.get(args.profileId);
        if (!prof) {
          return jsonResponse({ error: `Style profile not found: ${args.profileId}` }, true);
        }
        return jsonResponse({ profile: prof });
      }

      if (args.action === 'style_record_rule') {
        if (!args.rule || !args.rule.trim()) {
          return jsonResponse({ error: 'rule text is required for action="style_record_rule".' }, true);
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

      if (args.action === 'style_apply_to_kit') {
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
            targetAspect:
              existingKit?.targetAspect ?? (prof.format === 'reels' || prof.format === 'vsl' ? '9:16' : '16:9'),
            captionStyle:
              existingKit?.captionStyle ?? (prof.format === 'youtube' ? 'minimal_editorial' : 'hormozi_pop'),
            autoEmoji: existingKit?.autoEmoji ?? prof.format === 'reels',
            uppercase: existingKit?.uppercase ?? prof.format !== 'youtube',
            targetLufs: existingKit?.targetLufs ?? (prof.format === 'podcast' ? -16 : -14),
            bins:
              existingKit?.bins ?? ['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS'],
            lumetri: prof.color.lumetriAvg ?? existingKit?.lumetri,
            glossary: existingKit?.glossary ?? [],
            captionConfig: existingKit?.captionConfig,
            editingDefaults: {
              ...(existingKit?.editingDefaults ?? {}),
              minSilenceSec: Number(Math.max(0.15, Math.min(2.0, prof.pacing.minSilenceCutSec)).toFixed(2)),
              autoZoomPattern: mappedZoomPattern,
              ...(prof.motion.zoomFrequencySec >= 2
                ? { autoZoomIntervalSec: Math.round(prof.motion.zoomFrequencySec) }
                : {}),
              ...(prof.motion.avgZoomBoostPct >= 2
                ? { autoZoomBoostPct: Math.round(prof.motion.avgZoomBoostPct) }
                : {}),
              ...(prof.broll.brollFrequencySec >= 3
                ? { brollIntervalSec: Math.round(prof.broll.brollFrequencySec) }
                : {}),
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

      if (args.action === 'style_save_checkpoint') {
        const snap = args.snapshot ?? (await fetchSnapshot(args.sequenceName));
        const seqName = String(snap.sequenceName ?? args.sequenceName ?? 'active_sequence');
        const checkpointPath = ctx.styleProfiles.saveCheckpoint(seqName, snap);
        return jsonResponse({ status: 'verified', sequenceName: seqName, checkpointPath });
      }

      if (args.action === 'style_learn_from_diff') {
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
              error: `No baseline checkpoint found for '${seqName}'. Run style_save_checkpoint before manual edits or provide beforeSequenceName/beforeSnapshot.`
            },
            true
          );
        }

        const diffRes = await ctx.media.call<{
          afterDna: Record<string, unknown>;
          deltas: Record<string, unknown>;
          learnedRules: unknown[];
          summary: string;
        }>('media.diff_style_snapshots', {
          beforeSnapshot: beforeSnap,
          afterSnapshot: afterSnap,
          userNotes: args.userNotes
        });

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

      // action === 'style_extract_dna'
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

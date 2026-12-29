import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { BridgeHub } from '../../src/backend/bridge/hub.js';
import { ALL_CAPABILITIES } from '../../src/backend/contracts/bridge.js';
import type { MediaWorkerClient } from '../../src/backend/mcp/media-client.js';
import { createPremiereStudioContext } from '../../src/backend/mcp/server.js';
import { BrandKitStore } from '../../src/database/brand-kit-store.js';
import { MacroStore } from '../../src/database/macro-store.js';
import { StyleProfileStore } from '../../src/database/style-profile-store.js';

async function connectSimulatedPremiere(
  port: number,
  token: string,
  calls: Array<{ method: string; params: Record<string, unknown> }>,
  customResponder?: (method: string, params: Record<string, unknown>) => unknown
): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          backend: 'cep',
          extensionVersion: '4.0.0',
          premiereVersion: '27.0.0',
          token,
          capabilities: [...ALL_CAPABILITIES]
        })
      );
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'hello_ack') {
        resolve();
        return;
      }
      if (msg.jsonrpc === '2.0' && msg.method) {
        calls.push({ method: msg.method, params: msg.params ?? {} });
        let data: unknown = customResponder ? customResponder(msg.method, msg.params ?? {}) : undefined;
        if (data === undefined) {
          if (msg.method === 'sequence.createOrClone') {
            data = { action: 'clone', name: msg.params?.newName || 'Main__BACKUP_TEST', targetBin: msg.params?.targetBin };
          } else {
            data = { ok: true };
          }
        }
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data }));
      }
    });
    ws.once('error', reject);
  });
  return ws;
}

describe('mcp-server v4.0 (26 super-tools)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('maintains exact 26/26 super-tool parity with Apple Glass panel catalog and stays below 29-tool ceiling', () => {
    const catalogPath = path.resolve(process.cwd(), 'src', 'frontend', 'panel', 'commands-catalog.json');
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
      version: string;
      categories: Array<{ id: string; label: string }>;
      commands: Array<{
        tool: string;
        title: string;
        category: string;
        tier: string;
        summary: string;
        example: string;
      }>;
      workflows: Array<{ id: string; title: string; prompt: string }>;
    };

    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const { ctx } = createPremiereStudioContext({ hub, profile: 'full' });
    const registeredNames = ctx.registry.list('full').map((t) => t.name).sort();
    const catalogNames = catalog.commands.map((c) => c.tool).sort();

    expect(catalog.version).toBe('4.0.0');
    expect(registeredNames).toEqual(catalogNames);
    expect(registeredNames.length).toBe(26);
    expect(registeredNames.length).toBeLessThanOrEqual(28);

    const categoryIds = new Set(catalog.categories.map((c) => c.id));
    for (const cmd of catalog.commands) {
      expect(cmd.title.trim().length).toBeGreaterThan(2);
      expect(cmd.summary.trim().length).toBeGreaterThan(10);
      expect(cmd.example.trim().length).toBeGreaterThan(5);
      expect(categoryIds.has(cmd.category)).toBe(true);
      expect(['low', 'medium', 'scalable']).toContain(cmd.tier);
    }
    expect(catalog.workflows.length).toBe(10);
  });

  it('loads preserved v3.1 seeds (high-retention-ads Brand Kit and high-retention-ads-style Style Profile) from src/database/seeds/', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-seeds-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const brandKits = new BrandKitStore({ localDir: path.join(tmpDir, 'kits') });
    const styleProfiles = new StyleProfileStore({
      localDir: path.join(tmpDir, 'styles'),
      checkpointDir: path.join(tmpDir, 'ckpt')
    });
    const { ctx } = createPremiereStudioContext({ hub, brandKits, styleProfiles });
    cleanups.push(async () => {
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const kitsRes = await ctx.registry.invoke('ai_profile_and_style', { action: 'kit_list' }, ctx);
    const kitsPayload = JSON.parse((kitsRes.content[0] as { text: string }).text) as {
      brandKits: Array<{ id: string }>;
    };
    expect(kitsPayload.brandKits.length).toBeGreaterThanOrEqual(6);
    expect(kitsPayload.brandKits.some((k) => k.id === 'high-retention-ads')).toBe(true);
    expect(kitsPayload.brandKits.some((k) => k.id === 'corporate-ads-pro')).toBe(true);

    const styleRes = await ctx.registry.invoke(
      'ai_profile_and_style',
      { action: 'style_get', profileId: 'high-retention-ads-style' },
      ctx
    );
    expect(styleRes.isError).toBeUndefined();
    const stylePayload = JSON.parse((styleRes.content[0] as { text: string }).text) as {
      profile: { id: string; confidence: number; learnedRules: unknown[] };
    };
    expect(stylePayload.profile.id).toBe('high-retention-ads-style');
    expect(stylePayload.profile.confidence).toBeGreaterThanOrEqual(0.9);
    expect(stylePayload.profile.learnedRules.length).toBeGreaterThanOrEqual(4);

    const styleRes2 = await ctx.registry.invoke(
      'ai_profile_and_style',
      { action: 'style_get', profileId: 'corporate-ads-pro' },
      ctx
    );
    expect(styleRes2.isError).toBeUndefined();
    const stylePayload2 = JSON.parse((styleRes2.content[0] as { text: string }).text) as {
      profile: { id: string; learnedRules: unknown[] };
    };
    expect(stylePayload2.profile.id).toBe('corporate-ads-pro');
    expect(stylePayload2.profile.learnedRules.length).toBeGreaterThanOrEqual(10);
  });

  it('enforces SafetyGuard autoBackup/dryRun on timeline_edit, premiere_backup, and clip_motion auto_zoom', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-safe-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const macros = new MacroStore(path.join(tmpDir, 'macros'));
    const { ctx } = createPremiereStudioContext({ hub, macros, profile: 'full' });
    const { port, token } = await hub.start();

    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls);
    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // Dry-run triggers zero RPCs
    const dryRes = await ctx.registry.invoke(
      'timeline_edit',
      { mode: 'edit_clips', dryRun: true, operations: [{ action: 'razor', timeSec: 4.5, trackType: 'both' }] },
      ctx
    );
    expect(dryRes.isError).toBeUndefined();
    expect(recordedCalls).toHaveLength(0);

    // Real destructive edit with autoBackup=true clones to Backups FIRST
    const cutRes = await ctx.registry.invoke(
      'timeline_edit',
      { mode: 'edit_clips', autoBackup: true, operations: [{ action: 'razor', timeSec: 4.5, trackType: 'both' }] },
      ctx
    );
    expect(cutRes.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toEqual(['sequence.createOrClone', 'timeline.editClips']);
    expect(recordedCalls[0].params.targetBin).toBe('Backups');
    expect(recordedCalls[0].params.isBackup).toBe(true);

    // Explicit premiere_backup list & restore
    const listBk = await ctx.registry.invoke('premiere_backup', { action: 'list' }, ctx);
    expect(listBk.isError).toBeUndefined();
    expect(recordedCalls[recordedCalls.length - 1].method).toBe('backups.list');

    // Single AutoZoom injects 4 eased keyframes
    const zoomRes = await ctx.registry.invoke(
      'clip_motion',
      { action: 'auto_zoom', mode: 'single', trackIndex: 0, clipIndex: 0, startTimeSec: 1.0, baseScale: 100, targetScale: 118 },
      ctx
    );
    expect(zoomRes.isError).toBeUndefined();
    const kfCall = recordedCalls[recordedCalls.length - 1];
    expect(kfCall.method).toBe('parameters.keyframes');
    expect((kfCall.params.keyframes as unknown[]).length).toBe(4);
  });

  it('runs premiere_macro save/run and ai_qc_and_publish multimodal frames & technical_qc', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-macro-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'media.extract_frames') {
          return {
            filePath: 'C:/video.mp4',
            frames: [
              { timestampSec: 1.0, isContactSheet: true, width: 960, height: 540, mimeType: 'image/jpeg', filePath: 'C:/sheet.jpg', base64: 'ZmFrZWpwZWc=' }
            ]
          };
        }
        if (method === 'media.detect_black_frames') return { blackSegmentCount: 0, blackSegments: [] };
        if (method === 'media.analyze_loudness') return { integratedLufs: -14.1, truePeakDbtp: -1.4, recommendedGainDb: 0.1 };
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const macros = new MacroStore(path.join(tmpDir, 'macros'));
    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, macros });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls, (method) => {
      if (method === 'sequence.technicalAudit') return { gapCount: 0, flashFrameCount: 0, disabledClipCount: 0 };
      if (method === 'sequence.inspect') return { videoTracks: [{ clips: [{ mediaPath: 'C:/video.mp4' }] }] };
      return undefined;
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const inspectRes = await ctx.registry.invoke(
      'ai_qc_and_publish',
      { action: 'inspect_frames', filePath: 'C:/video.mp4', timestampsSec: [1.0], drawSafeZones: true },
      ctx
    );
    expect(inspectRes.content).toHaveLength(2);
    expect(inspectRes.content[1]).toEqual({ type: 'image', data: 'ZmFrZWpwZWc=', mimeType: 'image/jpeg' });

    const qcRes = await ctx.registry.invoke('ai_qc_and_publish', { action: 'technical_qc' }, ctx);
    expect(qcRes.isError).toBeUndefined();

    const saveMacro = await ctx.registry.invoke(
      'premiere_macro',
      {
        action: 'save',
        id: 'v4-test',
        name: 'V4 Test',
        steps: [{ tool: 'premiere_macro', args: { action: 'list' } }]
      },
      ctx
    );
    expect(saveMacro.isError).toBeUndefined();

    const runMacro = await ctx.registry.invoke('premiere_macro', { action: 'run', id: 'v4-test' }, ctx);
    expect(runMacro.isError).toBeUndefined();
  });

  it('executes ai_rough_cut (cut_by_phrase, cached detect_silences, remove_fillers, detect_bad_takes AutoRepeat PRO)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-rough-'));
    const prePath = path.join(tmpDir, 'preprocess.json');
    fs.writeFileSync(
      prePath,
      JSON.stringify({ keepRanges: [{ startSec: 0, endSec: 4.5 }, { startSec: 6.0, endSec: 12.0 }], silencesSummary: { removedSeconds: 1.5 } }),
      'utf8'
    );

    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const styleProfiles = new StyleProfileStore({
      localDir: path.join(tmpDir, 'styles'),
      checkpointDir: path.join(tmpDir, 'ckpt')
    });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'media.find_phrase_boundaries') {
          return {
            filePath: 'C:/raw.mp4',
            startSec: 779.05,
            endSec: 1089.2,
            durationSec: 310.15,
            startMatch: { cutSec: 779.05 },
            endMatch: { cutSec: 1089.2 }
          };
        }
        if (method === 'media.detect_filler_words') {
          return {
            fillerCount: 1,
            fillers: [{ word: 'ééé', startSec: 1.0, endSec: 1.4 }],
            keepRanges: [{ startSec: 0, endSec: 1.0 }, { startSec: 1.4, endSec: 5.0 }],
            removedSeconds: 0.4
          };
        }
        if (method === 'media.detect_bad_takes') {
          return {
            badTakeCount: 2,
            badTakes: [{ segmentIndex: 0 }, { segmentIndex: 1 }],
            cutRanges: [{ startSec: 0, endSec: 4.5 }],
            keepRanges: [{ startSec: 4.5, endSec: 12.0 }],
            removedSeconds: 4.5
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, styleProfiles });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls, (method) => {
      if (method === 'sequence.inspect') return { videoTracks: [{ clips: [{ mediaPath: 'C:/raw.mp4' }] }] };
      if (method === 'sequence.styleSnapshot') return { sequenceName: 'TestSeq', durationSec: 7.5, videoTracks: [], audioTracks: [] };
      return undefined;
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. cut_by_phrase resolves mediaPath from active sequence
    const phraseRes = await ctx.registry.invoke(
      'ai_rough_cut',
      {
        action: 'cut_by_phrase',
        approxStartSec: 778,
        startPhrase: 'capital de giro',
        approxEndSec: 1089,
        endPhrase: 'nossa empresa'
      },
      ctx
    );
    expect(phraseRes.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toEqual(['sequence.inspect', 'sequence.createOrClone', 'timeline.editClips']);

    // 2. detect_silences reuses preprocessPath cache
    const silRes = await ctx.registry.invoke(
      'ai_rough_cut',
      { action: 'detect_silences', preprocessPath: prePath, applyToTimeline: false },
      ctx
    );
    const silData = JSON.parse((silRes.content[0] as { text: string }).text);
    expect(silData.fromPreprocessCache).toBe(true);

    // 3. remove_fillers applies micro-crossfades
    const fillRes = await ctx.registry.invoke(
      'ai_rough_cut',
      { action: 'remove_fillers', transcriptPath: 'C:/tr.json', applyToTimeline: true, applyMicroCrossfades: true },
      ctx
    );
    expect(fillRes.isError).toBeUndefined();
    expect(recordedCalls.some((c) => c.method === 'audio.applyMicroCrossfades')).toBe(true);

    // 4. detect_bad_takes (AutoRepeat PRO) cuts and saves Style Checkpoint
    const repeatRes = await ctx.registry.invoke(
      'ai_rough_cut',
      {
        action: 'detect_bad_takes',
        transcriptPath: 'C:/tr.json',
        styleProfileId: 'high-retention-ads-style',
        applyToTimeline: true,
        saveStyleCheckpoint: true
      },
      ctx
    );
    expect(repeatRes.isError).toBeUndefined();
    const repeatPayload = JSON.parse((repeatRes.content[0] as { text: string }).text);
    expect(repeatPayload.styleCheckpointPath).toBeTruthy();
  });

  it('supports AutoB-Roll + AutoSFX, Split-Screen Smart Reframe, Color Match, Captions, and Style Diff Learning', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-social-'));
    const trPath = path.join(tmpDir, 'transcript.json');
    fs.writeFileSync(
      trPath,
      JSON.stringify({
        segments: [{ startSec: 2.0, endSec: 5.5, text: 'EBITDA e fluxo de caixa no escritorio.' }],
        words: [{ word: 'EBITDA', startSec: 2.0, endSec: 2.5 }]
      }),
      'utf8'
    );

    const mediaCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string, params: Record<string, unknown>) => {
        mediaCalls.push({ method, params });
        if (method === 'media.plan_and_fetch_broll') {
          return {
            slotCount: 1,
            matchedCount: 1,
            unmatchedCount: 0,
            stockStatus: 'local_only',
            slots: [{ index: 0, startSec: 2, endSec: 5.5, durationSec: 3.5, contextText: 'EBITDA', suggestedKeywords: ['ebitda'], searchQuery: 'ebitda', matchSource: 'local_library', filePath: 'C:/broll/fin.mp4', sourceWidth: 1920, sourceHeight: 1080, mediaDurationSec: 8 }]
          };
        }
        if (method === 'media.resolve_sfx') return { filePath: 'C:/sfx/whoosh.wav' };
        if (method === 'media.smart_reframe_track') {
          return {
            targetWidth: 1080,
            targetHeight: 1920,
            resolvedLayout: 'split_screen',
            twoFaceRatio: 0.9,
            scalePercent: 177.778,
            keyframes: [{ timeSec: 0, positionNormalized: [0.5, 0.5], interpolation: 'bezier' }],
            splitScreen: {
              scalePercent: 100,
              zeroBlackBarsGuaranteed: true,
              topPanel: { cropBottomPct: 50, keyframes: [{ timeSec: 0, positionNormalized: [0.5, 0.25], interpolation: 'bezier' }] },
              bottomPanel: { cropTopPct: 50, keyframes: [{ timeSec: 0, positionNormalized: [0.5, 0.75], interpolation: 'bezier' }] }
            }
          };
        }
        if (method === 'media.generate_animated_captions') return { assPath: 'C:/a.ass', srtPath: 'C:/a.srt', movPath: null, cueCount: 1 };
        if (method === 'media.compute_color_match') return { referenceStats: {}, targetStats: {}, recommendedLumetri: { exposure: 0.4, contrast: 8 } };
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const brandKits = new BrandKitStore({ localDir: path.join(tmpDir, 'kits') });
    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, brandKits });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls);

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. AutoB-Roll + AutoSFX
    const brollRes = await ctx.registry.invoke(
      'ai_broll',
      { transcriptPath: trPath, applyToTimeline: true, autoSfx: true, orientation: 'landscape' },
      ctx
    );
    expect(brollRes.isError).toBeUndefined();
    expect(recordedCalls.some((c) => c.method === 'timeline.insertBrollBatch')).toBe(true);
    expect(recordedCalls.some((c) => c.method === 'timeline.insertSfxBatch')).toBe(true);

    // 2. Split-Screen Smart Reframe
    const refRes = await ctx.registry.invoke(
      'ai_smart_reframe',
      { filePath: 'C:/pod.mp4', targetAspect: '9:16', layout: 'split_screen', applyToSequence: true, cloneSequenceName: 'Pod_Split' },
      ctx
    );
    expect(refRes.isError).toBeUndefined();
    expect(recordedCalls.some((c) => c.method === 'timeline.applyReframe')).toBe(true);

    // 3. Save custom Brand Kit with captionConfig and verify ai_captions inherits custom hex color
    const saveKitRes = await ctx.registry.invoke(
      'ai_profile_and_style',
      {
        action: 'kit_save',
        id: 'cliente-fin-v4',
        name: 'Cliente Financeiro v4',
        captionStyle: 'hormozi_pop',
        captionConfig: { fontName: 'Montserrat', highlightColorHex: '#FF9D2E' }
      },
      ctx
    );
    expect(saveKitRes.isError).toBeUndefined();

    const capRes = await ctx.registry.invoke(
      'ai_captions',
      { transcriptPath: trPath, brandKitId: 'cliente-fin-v4', renderMov: false },
      ctx
    );
    expect(capRes.isError).toBeUndefined();
    const capCall = mediaCalls.find((c) => c.method === 'media.generate_animated_captions');
    expect(capCall?.params.fontName).toBe('Montserrat');
    expect(capCall?.params.highlightColorHex).toBe('#FF9D2E');

    // 4. Auto-Color Match via color_lumetri
    const cmRes = await ctx.registry.invoke(
      'color_lumetri',
      { action: 'auto_match', referenceFilePath: 'C:/a.mp4', targetFilePath: 'C:/b.mp4', clipIndex: 1 },
      ctx
    );
    expect(cmRes.isError).toBeUndefined();
    expect(recordedCalls.some((c) => c.method === 'color.lumetri')).toBe(true);
  });

  it('compiles modular CEP host.jsx cleanly with zero ES3 lint issues and includes v4.1 session fixes', async () => {
    const { lintEs3 } = await import('../../infra/scripts/build-cep-jsx.mjs');
    const hostPath = path.resolve(process.cwd(), 'src', 'services', 'premiere-cep', 'host.jsx');
    const source = fs.readFileSync(hostPath, 'utf8');
    expect(lintEs3(source)).toEqual([]);
    expect(source).toContain('pproEnsureActiveSequence');
    expect(source).toContain('qeSeqT.addTracks');
    expect(source).toContain('isCapsuleJson');
  });

  it('supports adding audio tracks via timeline_utility and inserting audio-only media via timeline_edit', async () => {
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const { ctx } = createPremiereStudioContext({ hub, profile: 'full' });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls);
    cleanups.push(async () => {
      ws.close();
      await hub.stop();
    });

    const addTrk = await ctx.registry.invoke(
      'timeline_utility',
      { action: 'manage_tracks', sequenceName: 'Intro_Aulas', addAudioTracks: 1 },
      ctx
    );
    expect(addTrk.isError).toBeUndefined();
    expect(recordedCalls[0]).toEqual({
      method: 'timeline.manageTracks',
      params: {
        sequenceName: 'Intro_Aulas',
        trackType: 'video',
        trackIndex: 0,
        muted: undefined,
        locked: undefined,
        addVideoTracks: undefined,
        addAudioTracks: 1
      }
    });

    const insAud = await ctx.registry.invoke(
      'timeline_edit',
      {
        mode: 'insert_media',
        sequenceName: 'Intro_Aulas',
        nodeId: '000f4301',
        trackType: 'audio',
        audioTrackIndex: 1,
        timeSec: 0,
        autoBackup: false
      },
      ctx
    );
    expect(insAud.isError).toBeUndefined();
    expect(recordedCalls[1].method).toBe('timeline.insertMedia');
    expect(recordedCalls[1].params.trackType).toBe('audio');
    expect(recordedCalls[1].params.audioTrackIndex).toBe(1);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { BridgeHub } from '@premiere-studio/bridge-hub';
import { ALL_CAPABILITIES } from '@premiere-studio/contracts';
import { MacroStore } from '../src/macros.js';
import { MediaWorkerClient } from '../src/media-client.js';
import { createPremiereStudioContext } from '../src/server.js';

async function connectSimulatedPremiere(
  port: number,
  token: string,
  calls: Array<{ method: string; params: Record<string, unknown> }>
): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          backend: 'cep',
          extensionVersion: '1.0.0',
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
        let data: unknown = { ok: true };
        if (msg.method === 'sequence.createOrClone') {
          data = { action: 'clone', name: msg.params?.newName || 'Main__AI_BACKUP_TEST' };
        }
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data }));
      }
    });
    ws.once('error', reject);
  });
  return ws;
}

describe('mcp-server end-to-end', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('registers tools across profiles and enforces SafetyGuard autoBackup + dryRun', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-mcp-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const media = new MediaWorkerClient();
    const macros = new MacroStore(path.join(tmpDir, 'macros'));
    const { ctx } = createPremiereStudioContext({ hub, media, macros, profile: 'full' });
    const { port, token } = await hub.start();

    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls);

    cleanups.push(async () => {
      ws.close();
      await media.stop();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    expect(ctx.registry.list('full').length).toBeGreaterThanOrEqual(25);
    expect(ctx.registry.list('core').length).toBeLessThan(ctx.registry.list('full').length);

    // 1. Dry-run should not trigger any Premiere bridge RPC
    const dryRes = await ctx.registry.invoke(
      'timeline_edit_clips',
      {
        dryRun: true,
        operations: [{ action: 'razor', timeSec: 4.5, trackType: 'both' }]
      },
      ctx
    );
    expect(dryRes.isError).toBeUndefined();
    expect(recordedCalls).toHaveLength(0);

    // 2. Real destructive edit with autoBackup=true must clone sequence FIRST
    const cutRes = await ctx.registry.invoke(
      'timeline_edit_clips',
      {
        autoBackup: true,
        operations: [{ action: 'razor', timeSec: 4.5, trackType: 'both' }]
      },
      ctx
    );
    expect(cutRes.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toEqual([
      'sequence.createOrClone',
      'timeline.editClips'
    ]);

    // 3. AutoZoom injects 4 eased keyframes on Motion -> Scale
    const zoomRes = await ctx.registry.invoke(
      'clip_auto_zoom',
      { trackIndex: 0, clipIndex: 0, startTimeSec: 1.0, baseScale: 100, targetScale: 118 },
      ctx
    );
    expect(zoomRes.isError).toBeUndefined();
    const kfCall = recordedCalls[recordedCalls.length - 1];
    expect(kfCall.method).toBe('parameters.keyframes');
    expect((kfCall.params.keyframes as unknown[]).length).toBe(4);
  });

  it('runs macro_manage + macro_run and returns multimodal image blocks from ai_inspect_frames', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-mcp2-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'media.extract_frames') {
          return {
            filePath: 'C:/video.mp4',
            frames: [
              {
                timestampSec: 1.0,
                width: 960,
                height: 540,
                mimeType: 'image/jpeg',
                filePath: 'C:/frame_0.jpg',
                base64: 'ZmFrZWpwZWc='
              }
            ]
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const macros = new MacroStore(path.join(tmpDir, 'macros'));
    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, macros });
    cleanups.push(async () => {
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const inspectRes = await ctx.registry.invoke(
      'ai_inspect_frames',
      { filePath: 'C:/video.mp4', timestampsSec: [1.0], drawSafeZones: true },
      ctx
    );
    expect(inspectRes.content).toHaveLength(2);
    expect(inspectRes.content[1]).toEqual({
      type: 'image',
      data: 'ZmFrZWpwZWc=',
      mimeType: 'image/jpeg'
    });

    const saveMacro = await ctx.registry.invoke(
      'macro_manage',
      {
        action: 'save',
        id: 'custom-test',
        name: 'Custom Test',
        steps: [{ tool: 'macro_manage', args: { action: 'list' } }]
      },
      ctx
    );
    expect(saveMacro.isError).toBeUndefined();

    const runMacro = await ctx.registry.invoke('macro_run', { id: 'custom-test' }, ctx);
    expect(runMacro.isError).toBeUndefined();
  });

  it('executes 1-shot ai_cut_by_phrase resolving mediaPath from sequence_inspect and keeping phrase range', async () => {
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'media.find_phrase_boundaries') {
          return {
            filePath: 'C:/raw.mp4',
            device: 'cuda',
            startSec: 779.05,
            endSec: 1089.2,
            durationSec: 310.15,
            startMatch: { cutSec: 779.05, matchedText: 'a gente vai falar de capital', confidence: 0.96 },
            endMatch: { cutSec: 1089.2, matchedText: 'nossa empresa', confidence: 0.94 }
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];

    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve) => {
      ws.once('open', () => {
        ws.send(
          JSON.stringify({
            type: 'hello',
            backend: 'cep',
            extensionVersion: '1.0.0',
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
          recordedCalls.push({ method: msg.method, params: msg.params ?? {} });
          let data: unknown = { ok: true };
          if (msg.method === 'sequence.inspect') {
            data = { videoTracks: [{ clips: [{ mediaPath: 'C:/raw.mp4' }] }] };
          } else if (msg.method === 'sequence.createOrClone') {
            data = { action: 'clone', name: 'Seq__AI_BACKUP_TEST' };
          }
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data }));
        }
      });
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
    });

    const cutRes = await ctx.registry.invoke(
      'ai_cut_by_phrase',
      {
        approxStartSec: 778,
        startPhrase: 'a gente vai falar de capital de giro liquido',
        approxEndSec: 1089,
        endPhrase: 'nossa empresa',
        autoBackup: true
      },
      ctx
    );
    expect(cutRes.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toEqual([
      'sequence.inspect',
      'sequence.createOrClone',
      'timeline.editClips'
    ]);
    const editOps = recordedCalls[2].params.operations as Array<{
      action: string;
      keepRanges: Array<{ startSec: number; endSec: number }>;
    }>;
    expect(editOps[0].action).toBe('batch_keep_ranges');
    expect(editOps[0].keepRanges).toEqual([{ startSec: 779.05, endSec: 1089.2 }]);
  });

  it('sends Backups bin on snapshots, manages Brand Kits, and handles v2 tools', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-v2-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'system.hardware_profile') {
          return { hardwareTier: 'workstation', preferredEncoder: 'h264_nvenc' };
        }
        if (method === 'system.estimate_job') {
          return { tier: 'high_reasoning', requiresUserApproval: true, recommendedModel: 'Gemini 4 Neon' };
        }
        if (method === 'media.detect_filler_words') {
          return {
            fillerCount: 1,
            fillers: [{ word: 'ééé', startSec: 1.0, endSec: 1.4 }],
            keepRanges: [{ startSec: 0, endSec: 1.0 }, { startSec: 1.4, endSec: 5.0 }],
            removedSeconds: 0.4
          };
        }
        if (method === 'media.detect_black_frames') {
          return { blackSegmentCount: 0, blackSegments: [] };
        }
        if (method === 'media.analyze_loudness') {
          return { integratedLufs: -14.2, truePeakDbtp: -1.5, recommendedGainDb: 0.2 };
        }
        if (method === 'media.generate_fcpxml') {
          return { xmlPath: 'C:/tmp/test.xml', clipCount: 2, totalFrames: 150 };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { BrandKitStore } = await import('../src/brand-kits.js');
    const brandKits = new BrandKitStore({ localDir: path.join(tmpDir, 'kits') });
    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, brandKits });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];

    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve) => {
      ws.once('open', () => {
        ws.send(
          JSON.stringify({
            type: 'hello',
            backend: 'cep',
            extensionVersion: '1.0.0',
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
          recordedCalls.push({ method: msg.method, params: msg.params ?? {} });
          let data: unknown = { ok: true };
          if (msg.method === 'sequence.createOrClone') {
            data = { action: 'clone', name: 'Seq__BACKUP_TEST', targetBin: msg.params?.targetBin };
          } else if (msg.method === 'sequence.technicalAudit') {
            data = { gapCount: 0, flashFrameCount: 0, disabledClipCount: 0, mutedTrackCount: 0 };
          } else if (msg.method === 'sequence.inspect') {
            data = { videoTracks: [{ clips: [{ mediaPath: 'C:/video.mp4' }] }] };
          }
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data }));
        }
      });
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. Snapshot defaults to targetBin="Backups" and isBackup=true
    const snap = await ctx.registry.invoke('premiere_snapshot_sequence', {}, ctx);
    expect(snap.isError).toBeUndefined();
    expect(recordedCalls[0].params.targetBin).toBe('Backups');
    expect(recordedCalls[0].params.isBackup).toBe(true);

    // 2. Brand Kits built-in list + save
    const kitsList = await ctx.registry.invoke('brand_kit_manage', { action: 'list' }, ctx);
    expect(JSON.parse((kitsList.content[0] as { text: string }).text).brandKits.length).toBeGreaterThanOrEqual(3);

    // 3. Hardware profile & job cost estimate
    const hw = await ctx.registry.invoke('system_hardware_profile', {}, ctx);
    expect(JSON.parse((hw.content[0] as { text: string }).text).hardwareTier).toBe('workstation');
    const est = await ctx.registry.invoke('estimate_job_cost', { taskType: 'viral_curation', durationSec: 1800 }, ctx);
    expect(JSON.parse((est.content[0] as { text: string }).text).requiresUserApproval).toBe(true);

    // 4. AutoFiller with micro-crossfades
    const fillerRes = await ctx.registry.invoke(
      'ai_remove_fillers',
      { filePath: 'C:/video.mp4', transcriptPath: 'C:/tr.json', applyToTimeline: true, applyMicroCrossfades: true },
      ctx
    );
    expect(fillerRes.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toContain('audio.applyMicroCrossfades');

    // 5. Technical QC + FCPXML generation
    const qc = await ctx.registry.invoke('ai_technical_qc', {}, ctx);
    expect(qc.isError).toBeUndefined();
    const xml = await ctx.registry.invoke(
      'timeline_generate_fcpxml',
      { mediaPath: 'C:/video.mp4', keepRanges: [{ startSec: 0, endSec: 5 }], importToProject: true },
      ctx
    );
    expect(xml.isError).toBeUndefined();
    expect(recordedCalls.map((c) => c.method)).toContain('project.importFcpxml');
  });

  it('maintains 1:1 parity between registered MCP tools and config/commands-catalog.json', () => {
    const catalogPath = path.resolve(process.cwd(), 'config', 'commands-catalog.json');
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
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

    expect(catalogNames).toEqual(registeredNames);
    expect(catalogNames.length).toBe(52);

    const categoryIds = new Set(catalog.categories.map((c) => c.id));
    for (const cmd of catalog.commands) {
      expect(cmd.title.trim().length).toBeGreaterThan(2);
      expect(cmd.summary.trim().length).toBeGreaterThan(10);
      expect(cmd.example.trim().length).toBeGreaterThan(5);
      expect(categoryIds.has(cmd.category)).toBe(true);
      expect(['low', 'medium', 'scalable']).toContain(cmd.tier);
    }
    expect(catalog.workflows.length).toBeGreaterThanOrEqual(6);
  });

  it('reuses preprocessPath cache in ai_detect_silences without calling media.detect_silences', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-pre-'));
    const prePath = path.join(tmpDir, 'preprocess.json');
    fs.writeFileSync(
      prePath,
      JSON.stringify({
        keepRanges: [{ startSec: 0.0, endSec: 4.5 }, { startSec: 6.0, endSec: 12.0 }],
        silencesSummary: { removedSeconds: 1.5 }
      }),
      'utf8'
    );

    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    let workerCalled = false;
    const fakeMedia = {
      call: async () => {
        workerCalled = true;
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia });
    cleanups.push(async () => {
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const res = await ctx.registry.invoke(
      'ai_detect_silences',
      { filePath: 'C:/video.mp4', preprocessPath: prePath, applyToTimeline: false },
      ctx
    );
    expect(res.isError).toBeUndefined();
    expect(workerCalled).toBe(false);
    const parsed = JSON.parse((res.content[0] as { text: string }).text) as {
      fromPreprocessCache?: boolean;
      keepRanges: Array<{ startSec: number; endSec: number }>;
    };
    expect(parsed.fromPreprocessCache).toBe(true);
    expect(parsed.keepRanges).toHaveLength(2);
  });

  it('supports v2.5 AutoZoom batch, AutoB-Roll timeline insert, and Split-Screen Smart Reframe', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-v25-'));
    const trPath = path.join(tmpDir, 'transcript.json');
    fs.writeFileSync(
      trPath,
      JSON.stringify({
        segments: [
          { startSec: 2.0, endSec: 5.5, text: 'Fluxo de caixa no escritorio financeiro.' },
          { startSec: 11.0, endSec: 14.5, text: 'Resultados e lucro crescente.' }
        ]
      }),
      'utf8'
    );

    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string) => {
        if (method === 'media.plan_and_fetch_broll') {
          return {
            slotCount: 1,
            matchedCount: 1,
            unmatchedCount: 0,
            stockStatus: 'local_only',
            slots: [
              {
                index: 0,
                startSec: 2.0,
                endSec: 5.5,
                durationSec: 3.5,
                contextText: 'Fluxo de caixa no escritorio financeiro.',
                suggestedKeywords: ['fluxo', 'caixa', 'escritorio', 'financeiro'],
                searchQuery: 'fluxo caixa',
                matchSource: 'local_library',
                filePath: 'C:/broll/escritorio_financeiro.mp4',
                sourceWidth: 1920,
                sourceHeight: 1080,
                mediaDurationSec: 8.0
              }
            ]
          };
        }
        if (method === 'media.smart_reframe_track') {
          return {
            targetWidth: 1080,
            targetHeight: 1920,
            resolvedLayout: 'split_screen',
            twoFaceRatio: 0.92,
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
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = await connectSimulatedPremiere(port, token, recordedCalls);

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. Sequence rhythmic AutoZoom dispatches effects.batchAutoZoom with transcript triggers
    const batchZoom = await ctx.registry.invoke(
      'clip_auto_zoom',
      { mode: 'sequence_rhythmic', pattern: 'punch_in_out', intervalSec: 8, transcriptPath: trPath },
      ctx
    );
    expect(batchZoom.isError).toBeUndefined();
    const batchCall = recordedCalls.find((c) => c.method === 'effects.batchAutoZoom');
    expect(batchCall).toBeDefined();
    expect(batchCall?.params.triggerTimesSec).toEqual([2, 11]);

    // 2. AutoB-Roll applyToTimeline dispatches timeline.insertBrollBatch with autoBackup
    const brollRes = await ctx.registry.invoke(
      'ai_suggest_broll_slots',
      { transcriptPath: trPath, applyToTimeline: true, autoBackup: true, orientation: 'landscape' },
      ctx
    );
    expect(brollRes.isError).toBeUndefined();
    const brollCall = recordedCalls.find((c) => c.method === 'timeline.insertBrollBatch');
    expect(brollCall).toBeDefined();
    expect((brollCall?.params.placements as unknown[]).length).toBe(1);

    // 3. Split-screen Smart Reframe clones sequence & dispatches timeline.applyReframe
    const reframeRes = await ctx.registry.invoke(
      'ai_smart_reframe',
      { filePath: 'C:/video.mp4', targetAspect: '9:16', layout: 'split_screen', applyToSequence: true, cloneSequenceName: 'Pod_Split' },
      ctx
    );
    expect(reframeRes.isError).toBeUndefined();
    const applyReframeCall = recordedCalls.find((c) => c.method === 'timeline.applyReframe');
    expect(applyReframeCall).toBeDefined();
    expect(applyReframeCall?.params.resolvedLayout).toBe('split_screen');
  });

  it('supports v3.0 Brand Kit glossary + custom captions, AutoSFX, Auto-Color Match, and Publish Package', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-v30-'));
    const trPath = path.join(tmpDir, 'transcript.json');
    fs.writeFileSync(
      trPath,
      JSON.stringify({
        segments: [
          { startSec: 1.5, endSec: 5.0, text: 'EBITDA e fluxo de caixa.' },
          { startSec: 10.0, endSec: 15.0, text: 'Resultado final liquido.' }
        ],
        words: [
          { word: 'EBITDA', startSec: 1.5, endSec: 2.0 },
          { word: 'liquido', startSec: 2.1, endSec: 2.6 }
        ]
      }),
      'utf8'
    );

    const mediaCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string, params: Record<string, unknown>) => {
        mediaCalls.push({ method, params });
        if (method === 'media.generate_animated_captions') {
          return { assPath: 'C:/tmp/a.ass', srtPath: 'C:/tmp/a.srt', movPath: null, cueCount: 1 };
        }
        if (method === 'media.resolve_sfx') {
          return { sfxType: params.sfxType, filePath: 'C:/sfx/whoosh.wav', source: 'synthesized', durationSec: 0.32 };
        }
        if (method === 'media.compute_color_match') {
          return {
            referenceStats: { lMean: 120 },
            targetStats: { lMean: 105 },
            recommendedLumetri: { exposure: 0.39, contrast: 8, temperature: -4, tint: 1, saturation: 103 }
          };
        }
        if (method === 'media.build_publish_package') {
          return {
            reportPath: 'C:/tmp/ENTREGA_video.md',
            contactSheetPath: 'C:/tmp/thumbnails_contact_sheet.jpg',
            contactSheetBase64: 'ZmFrZXRodW1i',
            thumbnails: [{ index: 1, timeSec: 2.5, timestamp: '00:03', score: 120, hasFace: true, filePath: 'C:/tmp/t1.jpg' }],
            chapters: [
              { timeSec: 0, timestamp: '00:00', title: 'EBITDA e fluxo' },
              { timeSec: 10, timestamp: '00:10', title: 'Resultado final liquido' }
            ],
            youtubeChaptersText: '00:00 EBITDA e fluxo\n00:10 Resultado final liquido',
            titleSuggestions: ['EBITDA e fluxo'],
            hashtags: ['#ebitda']
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { BrandKitStore } = await import('../src/brand-kits.js');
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

    // 1. Save custom Brand Kit v3 with glossary + captionConfig + editingDefaults
    const kitSave = await ctx.registry.invoke(
      'brand_kit_manage',
      {
        action: 'save',
        id: 'cliente-fin',
        name: 'Cliente Financeiro',
        glossary: ['EBITDA', 'Capital de Giro'],
        captionConfig: { fontName: 'Montserrat', highlightColorHex: '#FF5500' },
        editingDefaults: { sfxGainDb: -16 }
      },
      ctx
    );
    expect(kitSave.isError).toBeUndefined();

    // 2. Brand-kit integrated captions pass custom font & hex highlight color to worker
    const capRes = await ctx.registry.invoke(
      'ai_generate_animated_captions',
      { transcriptPath: trPath, brandKitId: 'cliente-fin', renderMov: false },
      ctx
    );
    expect(capRes.isError).toBeUndefined();
    const capCall = mediaCalls.find((c) => c.method === 'media.generate_animated_captions');
    expect(capCall?.params.fontName).toBe('Montserrat');
    expect(capCall?.params.highlightColorHex).toBe('#FF5500');

    // 3. AutoZoom with autoSfx triggers timeline.insertSfxBatch on A3 using kit gain
    const zoomSfx = await ctx.registry.invoke(
      'clip_auto_zoom',
      {
        mode: 'sequence_rhythmic',
        transcriptPath: trPath,
        brandKitId: 'cliente-fin',
        autoSfx: true,
        sfxType: 'whoosh'
      },
      ctx
    );
    expect(zoomSfx.isError).toBeUndefined();
    const sfxCall = recordedCalls.find((c) => c.method === 'timeline.insertSfxBatch');
    expect(sfxCall).toBeDefined();
    expect(sfxCall?.params.gainDb).toBe(-16);

    // 4. Auto-Color Match computes Lumetri delta & applies to clip
    const colorMatchRes = await ctx.registry.invoke(
      'color_lumetri_manage',
      {
        action: 'auto_match',
        referenceFilePath: 'C:/camA.mp4',
        targetFilePath: 'C:/camB.mp4',
        trackIndex: 0,
        clipIndex: 1
      },
      ctx
    );
    expect(colorMatchRes.isError).toBeUndefined();
    const lumCall = recordedCalls.find((c) => c.method === 'color.lumetri');
    expect((lumCall?.params.settings as { exposure: number }).exposure).toBe(0.39);

    // 5. Publish package places chapter markers and emits thumbnail contact sheet image block
    const pubRes = await ctx.registry.invoke(
      'ai_build_publish_package',
      { filePath: 'C:/final.mp4', transcriptPath: trPath, addChapterMarkers: true },
      ctx
    );
    expect(pubRes.isError).toBeUndefined();
    expect(pubRes.content).toHaveLength(2);
    expect(recordedCalls.some((c) => c.method === 'timeline.manageMarkers')).toBe(true);
  });

  it('learns editing Style DNA and post-revision diffs into StyleProfileStore and Brand Kits', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-style-'));
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });

    const beforeSnap = {
      sequenceName: 'MeuCorte',
      durationSec: 12,
      videoTracks: [
        {
          index: 0,
          clips: [
            { index: 0, name: 'C1', startSec: 0, endSec: 6, inPointSec: 0, outPointSec: 6, scaleValue: 100, scaleTimeVarying: false },
            { index: 1, name: 'C2', startSec: 6, endSec: 12, inPointSec: 7, outPointSec: 13, scaleValue: 115, scaleTimeVarying: false }
          ]
        }
      ],
      audioTracks: [
        { index: 0, clips: [{ index: 0, startSec: 0, endSec: 12, gainDb: 0 }] },
        { index: 2, clips: [{ index: 0, startSec: 6, endSec: 6.3, gainDb: -18 }] }
      ]
    };

    const afterSnap = {
      ...beforeSnap,
      videoTracks: [
        {
          index: 0,
          clips: [
            { index: 0, name: 'C1', startSec: 0, endSec: 6, inPointSec: 0, outPointSec: 6, scaleValue: 100, scaleTimeVarying: false },
            { index: 1, name: 'C2', startSec: 6, endSec: 12, inPointSec: 7, outPointSec: 13, scaleValue: 110, scaleTimeVarying: false }
          ]
        }
      ],
      audioTracks: [
        { index: 0, clips: [{ index: 0, startSec: 0, endSec: 12, gainDb: 0 }] },
        { index: 2, clips: [{ index: 0, startSec: 6, endSec: 6.3, gainDb: -21 }] }
      ]
    };

    let currentSnap = beforeSnap;
    const fakeMedia = {
      call: async (method: string, params: Record<string, unknown>) => {
        if (method === 'media.extract_style_dna') {
          return {
            sequenceName: 'MeuCorte',
            clipCountV1: 2,
            brollCount: 0,
            sfxCount: 1,
            pacing: { avgClipDurationSec: 6, hookAvgClipDurationSec: 6, estimatedCutPaddingSec: 0.08, minSilenceCutSec: 1.0, removedFillerRatio: 0.8, pullsOpeningHook: false },
            motion: { preferredZoomPattern: 'alternating_cuts', avgZoomBoostPct: 15, zoomFrequencySec: 12, usesKeyframedScale: false },
            broll: { usesBroll: false, brollFrequencySec: 0, avgBrollDurationSec: 0, brollCoveragePct: 0 },
            audio: { voiceAvgGainDb: 0, musicAvgGainDb: null, musicUsesDucking: false, sfxAvgGainDb: -18, sfxFrequencySec: 12 },
            color: {},
            inferredRules: [{ id: 'rule_1', category: 'zoom', rule: 'Zoom alternado ~15%', weight: 1, source: 'dna', updatedAt: new Date().toISOString() }]
          };
        }
        if (method === 'media.diff_style_snapshots') {
          return {
            sequenceName: 'MeuCorte',
            afterDna: {
              sequenceName: 'MeuCorte',
              clipCountV1: 2,
              brollCount: 0,
              sfxCount: 1,
              pacing: { avgClipDurationSec: 6, hookAvgClipDurationSec: 6, estimatedCutPaddingSec: 0.08, minSilenceCutSec: 1.0, removedFillerRatio: 0.8, pullsOpeningHook: false },
              motion: { preferredZoomPattern: 'alternating_cuts', avgZoomBoostPct: 10, zoomFrequencySec: 12, usesKeyframedScale: false },
              broll: { usesBroll: false, brollFrequencySec: 0, avgBrollDurationSec: 0, brollCoveragePct: 0 },
              audio: { voiceAvgGainDb: 0, musicAvgGainDb: null, musicUsesDucking: false, sfxAvgGainDb: -21, sfxFrequencySec: 12 },
              color: {}
            },
            deltas: { deltaZoomBoostPct: -5, deltaSfxDb: -3, avgTrimDeltaStartMs: 0, avgTrimDeltaEndMs: 0 },
            learnedRules: [{ id: 'rule_diff_1', category: 'audio', rule: 'SFX preferido em -21 dB', weight: 1.8, source: 'diff', updatedAt: new Date().toISOString() }],
            summary: 'zoom 10%; SFX -21 dB'
          };
        }
        if (method === 'media.merge_style_profile') {
          const ex = params.existing as { samplesAnalyzed?: number; diffSessionsLearned?: number } | null;
          const isDiff = Boolean(params.diffResult);
          const dna = params.newDna as { pacing: unknown; motion: unknown; broll: unknown; audio: unknown; color: unknown };
          return {
            id: 'meu-estilo',
            name: 'Meu Estilo',
            format: 'reels',
            samplesAnalyzed: (ex?.samplesAnalyzed ?? 0) + (isDiff ? 0 : 1),
            diffSessionsLearned: (ex?.diffSessionsLearned ?? 0) + (isDiff ? 1 : 0),
            confidence: isDiff ? 0.55 : 0.3,
            pacing: dna.pacing,
            motion: dna.motion,
            broll: dna.broll,
            audio: dna.audio,
            color: dna.color,
            learnedRules: (isDiff
              ? [{ id: 'rule_diff_1', category: 'audio', rule: 'SFX preferido em -21 dB', weight: 1.8, source: 'diff', updatedAt: new Date().toISOString() }]
              : []),
            history: [],
            updatedAt: new Date().toISOString(),
            builtIn: false
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { StyleProfileStore } = await import('../src/style-profiles.js');
    const { BrandKitStore } = await import('../src/brand-kits.js');
    const styleProfiles = new StyleProfileStore({
      repoDir: path.join(tmpDir, 'repo-styles'),
      localDir: path.join(tmpDir, 'local-styles'),
      checkpointDir: path.join(tmpDir, 'checkpoints')
    });
    const brandKits = new BrandKitStore({ localDir: path.join(tmpDir, 'kits') });

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, styleProfiles, brandKits });
    const { port, token } = await hub.start();

    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve) => {
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'hello', backend: 'cep', extensionVersion: '1.0.0', premiereVersion: '27.0.0', token, capabilities: [...ALL_CAPABILITIES] }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.type === 'hello_ack') { resolve(); return; }
        if (msg.jsonrpc === '2.0' && msg.method === 'sequence.styleSnapshot') {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data: currentSnap }));
        }
      });
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // 1. Extract DNA from existing timeline
    const dnaRes = await ctx.registry.invoke('ai_style_learn', { action: 'extract_dna', profileId: 'meu-estilo', format: 'reels' }, ctx);
    expect(dnaRes.isError).toBeUndefined();

    // 2. Save checkpoint -> user alters sequence -> learn_from_diff
    const cpRes = await ctx.registry.invoke('ai_style_learn', { action: 'save_checkpoint' }, ctx);
    expect(cpRes.isError).toBeUndefined();

    currentSnap = afterSnap;
    const diffRes = await ctx.registry.invoke('ai_style_learn', { action: 'learn_from_diff', profileId: 'meu-estilo' }, ctx);
    expect(diffRes.isError).toBeUndefined();
    const diffObj = JSON.parse((diffRes.content[0] as { text: string }).text) as { profile: { diffSessionsLearned: number } };
    expect(diffObj.profile.diffSessionsLearned).toBe(1);

    // 3. Record manual rule & sync learned profile to Brand Kit
    const ruleRes = await ctx.registry.invoke('ai_style_learn', { action: 'record_rule', profileId: 'meu-estilo', ruleCategory: 'narrative', rule: 'Abrir com frase forte' }, ctx);
    expect(ruleRes.isError).toBeUndefined();

    const kitRes = await ctx.registry.invoke('ai_style_learn', { action: 'apply_to_brand_kit', profileId: 'meu-estilo', brandKitId: 'kit-aprendido' }, ctx);
    expect(kitRes.isError).toBeUndefined();
    expect(brandKits.get('kit-aprendido')?.editingDefaults?.sfxGainDb).toBe(-21);
  });

  it('executes 1-shot AutoRepeat PRO using learned StyleProfile padding, micro-crossfades, and saves checkpoint', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-rep-'));
    const trPath = path.join(tmpDir, 'transcript.json');
    fs.writeFileSync(trPath, JSON.stringify({ segments: [], words: [] }), 'utf8');

    const { StyleProfileStore } = await import('../src/style-profiles.js');
    const styleProfiles = new StyleProfileStore({
      repoDir: path.join(tmpDir, 'repo-styles'),
      localDir: path.join(tmpDir, 'local-styles'),
      checkpointDir: path.join(tmpDir, 'checkpoints')
    });
    styleProfiles.save({
      id: 'meu-estilo-seco',
      name: 'Meu Estilo Seco',
      format: 'reels',
      samplesAnalyzed: 3,
      diffSessionsLearned: 1,
      confidence: 0.72,
      pacing: {
        avgClipDurationSec: 3.5,
        hookAvgClipDurationSec: 2.0,
        estimatedCutPaddingSec: 0.04,
        minSilenceCutSec: 0.35,
        removedFillerRatio: 0.9,
        pullsOpeningHook: true
      },
      motion: { preferredZoomPattern: 'punch_in_out', avgZoomBoostPct: 14, zoomFrequencySec: 6, usesKeyframedScale: true },
      broll: { usesBroll: false, brollFrequencySec: 0, avgBrollDurationSec: 0, brollCoveragePct: 0 },
      audio: { voiceAvgGainDb: 0, musicAvgGainDb: null, musicUsesDucking: false, sfxAvgGainDb: null, sfxFrequencySec: null },
      color: {},
      learnedRules: [],
      history: [],
      updatedAt: new Date().toISOString(),
      builtIn: false
    });

    let mediaParams: Record<string, unknown> = {};
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    const fakeMedia = {
      call: async (method: string, params: Record<string, unknown>) => {
        if (method === 'media.detect_bad_takes') {
          mediaParams = params;
          return {
            badTakeCount: 2,
            badTakes: [{ segmentIndex: 0 }, { segmentIndex: 1 }],
            cutRanges: [{ startSec: 0, endSec: 5.5 }],
            keepRanges: [{ startSec: 5.5, endSec: 15.0 }],
            removedSeconds: 5.5
          };
        }
        return {};
      },
      stop: async () => {}
    } as unknown as MediaWorkerClient;

    const { ctx } = createPremiereStudioContext({ hub, media: fakeMedia, styleProfiles });
    const { port, token } = await hub.start();
    const recordedCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve) => {
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'hello', backend: 'cep', extensionVersion: '1.0.0', premiereVersion: '27.0.0', token, capabilities: [...ALL_CAPABILITIES] }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.type === 'hello_ack') { resolve(); return; }
        if (msg.jsonrpc === '2.0' && msg.method) {
          recordedCalls.push({ method: msg.method, params: msg.params ?? {} });
          let data: unknown = { ok: true };
          if (msg.method === 'sequence.createOrClone') data = { action: 'clone', name: 'Seq__BACKUP_TEST' };
          if (msg.method === 'sequence.styleSnapshot') data = { sequenceName: 'SeqAutoRepeat', videoTracks: [], audioTracks: [] };
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ok: true, data }));
        }
      });
    });

    cleanups.push(async () => {
      ws.close();
      await hub.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const repRes = await ctx.registry.invoke(
      'ai_detect_bad_takes',
      {
        transcriptPath: trPath,
        styleProfileId: 'meu-estilo-seco',
        applyToTimeline: true,
        applyMicroCrossfades: true,
        saveStyleCheckpoint: true,
        autoBackup: true
      },
      ctx
    );
    expect(repRes.isError).toBeUndefined();
    expect(mediaParams.paddingBeforeSec).toBe(0.04);
    expect(mediaParams.paddingAfterSec).toBe(0.04);
    expect(recordedCalls.map((c) => c.method)).toEqual([
      'sequence.createOrClone',
      'timeline.editClips',
      'audio.applyMicroCrossfades',
      'sequence.styleSnapshot'
    ]);
    expect(styleProfiles.loadCheckpoint('SeqAutoRepeat')).toBeDefined();
  });
});

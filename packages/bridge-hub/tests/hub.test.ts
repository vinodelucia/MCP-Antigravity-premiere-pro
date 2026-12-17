import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { BridgeBackend, CapabilityId, ClientRole } from '@premiere-studio/contracts';
import { BridgeHub, readBridgeSession, writeBridgeSession } from '../src/index.js';

interface MockClient {
  ws: WebSocket;
  receivedMethods: string[];
  close: () => Promise<void>;
}

async function connectMockBridge(
  port: number,
  token: string,
  backend: BridgeBackend,
  capabilities: CapabilityId[],
  handler: (method: string, params: Record<string, unknown>) => { ok: boolean; data?: unknown; error?: { code: string; message: string } }
): Promise<MockClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const receivedMethods: string[] = [];

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          backend,
          extensionVersion: '1.0.0',
          premiereVersion: '27.0.0',
          token,
          capabilities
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
        receivedMethods.push(msg.method);
        const result = handler(msg.method, msg.params ?? {});
        ws.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            ok: result.ok,
            data: result.data,
            error: result.error
          })
        );
      }
    });
    ws.once('error', reject);
  });

  return {
    ws,
    receivedMethods,
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      })
  };
}

describe('bridge-hub', () => {
  const hubs: BridgeHub[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (hubs.length > 0) {
      await hubs.pop()?.stop();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes session discovery file and routes UXP-primary with CEP fallback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-hub-'));
    tempDirs.push(tmpDir);
    const sessionPath = path.join(tmpDir, 'bridge-session.json');

    const hub = new BridgeHub({ port: 0, sessionFilePath: sessionPath });
    hubs.push(hub);
    const { port, token } = await hub.start();

    const sessionFile = readBridgeSession(sessionPath);
    expect(sessionFile?.port).toBe(port);
    expect(sessionFile?.token).toBe(token);

    const uxp = await connectMockBridge(
      port,
      token,
      'uxp',
      ['project.read', 'sequence.read'],
      (method) => ({ ok: true, data: { from: 'uxp', method } })
    );
    const cep = await connectMockBridge(
      port,
      token,
      'cep',
      ['project.read', 'sequence.read', 'sequence.razor', 'mogrt.write'],
      (method) => ({ ok: true, data: { from: 'cep', method } })
    );

    // UXP preferred for shared capability
    const readRes = await hub.call('sequence.inspect', {}, { requiredCapability: 'sequence.read' });
    expect(readRes.ok).toBe(true);
    expect(readRes.backend).toBe('uxp');

    // CEP fallback for capability not advertised by UXP
    const razorRes = await hub.call(
      'timeline.editClips',
      { action: 'razor' },
      { requiredCapability: 'sequence.razor', mutating: true }
    );
    expect(razorRes.ok).toBe(true);
    expect(razorRes.backend).toBe('cep');

    await uxp.close();
    await cep.close();
  });

  it('never blind-retries a mutating command on CEP after UXP timeout', async () => {
    const hub = new BridgeHub({ port: 0, writeSessionFile: false, defaultTimeoutMs: 120 });
    hubs.push(hub);
    const { port, token } = await hub.start();

    // UXP hangs on mutating call
    const uxpWs = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve) => {
      uxpWs.once('open', () => {
        uxpWs.send(
          JSON.stringify({
            type: 'hello',
            backend: 'uxp',
            extensionVersion: '1.0.0',
            premiereVersion: '27.0.0',
            token,
            capabilities: ['sequence.edit']
          })
        );
      });
      uxpWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.type === 'hello_ack') resolve();
        // intentionally never respond to JSON-RPC request
      });
    });

    const cep = await connectMockBridge(port, token, 'cep', ['sequence.edit'], () => ({
      ok: true,
      data: { shouldNotRun: true }
    }));

    const res = await hub.call(
      'timeline.editClips',
      {},
      { requiredCapability: 'sequence.edit', mutating: true, timeoutMs: 100 }
    );
    expect(res.ok).toBe(false);
    expect(res.status).toBe('committed_unverified');
    expect(res.backend).toBe('uxp');
    expect(cep.receivedMethods).toHaveLength(0);

    uxpWs.close();
    await cep.close();
  });

  it('self-heals stale dead-PID session files without overwriting live-PID session files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppro-stale-'));
    tempDirs.push(tmpDir);
    const sessionPath = path.join(tmpDir, 'bridge-session.json');

    // 1. Dead PID in bridge-session.json should be overwritten by ensureSessionFile()
    writeBridgeSession(
      { port: 39999, token: 'dead-token-1234567890', pid: 999999, updatedAt: new Date().toISOString() },
      sessionPath
    );

    const hub = new BridgeHub({ port: 0, sessionFilePath: sessionPath, writeSessionFile: true });
    hubs.push(hub);
    const { port, token } = await hub.start();

    const healed = readBridgeSession(sessionPath);
    expect(healed?.port).toBe(port);
    expect(healed?.token).toBe(token);
    expect(healed?.pid).toBe(process.pid);

    // 2. If another live PID owns bridge-session.json, ensureSessionFile() must NOT overwrite it
    writeBridgeSession(
      { port: 37777, token: 'live-other-token-1234', pid: process.ppid, updatedAt: new Date().toISOString() },
      sessionPath
    );
    const check = hub.ensureSessionFile();
    expect(check.written).toBe(false);
    expect(readBridgeSession(sessionPath)?.port).toBe(37777);
  });

  it('keeps active panel connected and puts late headless CEP client into standby (4002)', async () => {
    const hub = new BridgeHub({ port: 0, writeSessionFile: false });
    hubs.push(hub);
    const { port, token } = await hub.start();

    const panel = await connectMockBridge(port, token, 'cep', ['sequence.read'], () => ({
      ok: true,
      data: { role: 'panel' }
    }));

    const headlessWs = new WebSocket(`ws://127.0.0.1:${port}`);
    const events: string[] = [];
    const closeCode = await new Promise<number>((resolve, reject) => {
      headlessWs.once('open', () => {
        headlessWs.send(
          JSON.stringify({
            type: 'hello',
            backend: 'cep',
            clientRole: 'headless' satisfies ClientRole,
            extensionVersion: '1.0.0',
            premiereVersion: '27.0.0',
            token,
            capabilities: ['sequence.read']
          })
        );
      });
      headlessWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        events.push(msg.type);
      });
      headlessWs.once('close', (code) => resolve(code));
      headlessWs.once('error', reject);
    });

    expect(events).toContain('standby');
    expect(closeCode).toBe(4002);

    // Active panel must still respond cleanly
    const res = await hub.call('sequence.inspect', {}, { requiredCapability: 'sequence.read' });
    expect(res.ok).toBe(true);
    expect((res.data as { role: string }).role).toBe('panel');

    // Broadcast live progress telemetry to connected panel sockets
    const progressPromise = new Promise<{ type: string; job: string; percent: number }>((resolve) => {
      panel.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.type === 'progress') resolve(msg);
      });
    });
    const delivered = hub.emitProgress('Whisper', 'Transcrevendo...', 55);
    expect(delivered).toBe(1);
    const progMsg = await progressPromise;
    expect(progMsg.job).toBe('Whisper');
    expect(progMsg.percent).toBe(55);

    await panel.close();
  });
});

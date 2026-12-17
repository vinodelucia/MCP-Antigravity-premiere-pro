import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  BridgeRequestSchema,
  BridgeResponseSchema,
  HandshakePayloadSchema,
  type BridgeBackend,
  type BridgeErrorCode,
  type BridgeResponse,
  type CapabilityId,
  type PreferredBackend
} from '@premiere-studio/contracts';
import {
  createBridgeToken,
  getSessionFilePath,
  isProcessAlive,
  loadOrCreateBridgeToken,
  readBridgeSession,
  removeBridgeSession,
  writeBridgeSession,
  type BridgeSessionInfo
} from './auth.js';
import { CapabilityRouter, type ConnectedSession } from './router.js';

export interface BridgeHubOptions {
  port?: number;
  host?: string;
  token?: string;
  sessionFilePath?: string;
  writeSessionFile?: boolean;
  defaultTimeoutMs?: number;
}

export interface DispatchOptions {
  requiredCapability?: CapabilityId;
  preferredBackend?: PreferredBackend;
  mutating?: boolean;
  timeoutMs?: number;
}

export interface DispatchResult {
  ok: boolean;
  backend?: BridgeBackend;
  status: 'verified' | 'committed_unverified' | 'not_applied' | 'failed';
  data?: unknown;
  error?: {
    code: BridgeErrorCode;
    message: string;
    details?: unknown;
  };
}

interface PendingCall {
  resolve: (res: BridgeResponse) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  backend: BridgeBackend;
  method: string;
  mutating: boolean;
}

export class BridgeHub {
  readonly router = new CapabilityRouter();
  private wss: WebSocketServer | null = null;
  private sockets = new Map<string, WebSocket>();
  private pending = new Map<string, PendingCall>();
  private port = 0;
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly token: string;
  private readonly sessionFilePath: string;
  private readonly shouldWriteSessionFile: boolean;
  private readonly defaultTimeoutMs: number;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private sessionTimer: NodeJS.Timeout | null = null;

  constructor(options: BridgeHubOptions = {}) {
    this.host = options.host ?? '127.0.0.1';
    this.requestedPort = options.port ?? Number(process.env.PREMIERE_BRIDGE_PORT || 37219);
    this.sessionFilePath = options.sessionFilePath ?? getSessionFilePath();
    this.shouldWriteSessionFile =
      options.writeSessionFile ?? process.env.PREMIERE_BRIDGE_NO_SESSION_FILE !== '1';
    this.token =
      options.token ??
      (this.shouldWriteSessionFile
        ? loadOrCreateBridgeToken(path.dirname(this.sessionFilePath))
        : createBridgeToken());
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
  }

  getSessionFilePath(): string {
    return this.sessionFilePath;
  }

  ensureSessionFile(): { written: boolean; session: BridgeSessionInfo | null } {
    if (!this.shouldWriteSessionFile || this.port <= 0) {
      return { written: false, session: readBridgeSession(this.sessionFilePath) };
    }
    const existing = readBridgeSession(this.sessionFilePath);
    if (!existing || existing.pid === process.pid || !isProcessAlive(existing.pid)) {
      const info: BridgeSessionInfo = {
        port: this.port,
        token: this.token,
        pid: process.pid,
        updatedAt: new Date().toISOString()
      };
      writeBridgeSession(info, this.sessionFilePath);
      return { written: true, session: info };
    }
    return { written: false, session: existing };
  }

  getPort(): number {
    return this.port;
  }

  getToken(): string {
    return this.token;
  }

  broadcastEvent(
    event: Record<string, unknown>,
    roles: Array<'panel' | 'headless'> = ['panel']
  ): number {
    let delivered = 0;
    const payload = JSON.stringify(event);
    const roleSet = new Set(roles);
    for (const summary of this.router.listSessions()) {
      const session = this.router.getSession(summary.backend);
      if (!session || !roleSet.has(session.clientRole)) continue;
      const ws = this.sockets.get(session.id);
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(payload);
          delivered++;
        } catch {
          // Ignore individual socket write errors on status broadcast
        }
      }
    }
    return delivered;
  }

  emitProgress(job: string, message: string, percent: number, active = true): number {
    return this.broadcastEvent({
      type: 'progress',
      job,
      message,
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      active,
      timestamp: new Date().toISOString()
    });
  }

  async start(): Promise<{ port: number; token: string }> {
    if (this.wss) {
      return { port: this.port, token: this.token };
    }

    const candidates =
      this.requestedPort === 0
        ? [0]
        : [this.requestedPort, this.requestedPort + 1, this.requestedPort + 2, 0];

    let lastErr: unknown;
    for (const candidate of candidates) {
      try {
        this.wss = await this.listenOnPort(candidate);
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!this.wss) {
      throw new Error(`Failed to start BridgeHub WebSocket server: ${String(lastErr)}`);
    }

    const addr = this.wss.address() as AddressInfo;
    this.port = addr.port;

    if (this.shouldWriteSessionFile) {
      this.ensureSessionFile();
      this.sessionTimer = setInterval(() => {
        this.ensureSessionFile();
      }, 5_000);
      this.sessionTimer.unref();
    }

    this.heartbeatTimer = setInterval(() => {
      for (const ws of this.sockets.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }
    }, 15_000);
    this.heartbeatTimer.unref();

    return { port: this.port, token: this.token };
  }

  private listenOnPort(port: number): Promise<WebSocketServer> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServer({ host: this.host, port });
      const onError = (err: Error): void => {
        server.removeAllListeners();
        reject(err);
      };
      server.once('error', onError);
      server.once('listening', () => {
        server.off('error', onError);
        this.attachServerHandlers(server);
        resolve(server);
      });
    });
  }

  private attachServerHandlers(server: WebSocketServer): void {
    server.on('connection', (ws) => {
      const sessionId = crypto.randomUUID();
      let registeredBackend: BridgeBackend | null = null;

      ws.on('pong', () => {
        if (registeredBackend) {
          this.router.touchHeartbeat(registeredBackend, sessionId);
        }
      });

      ws.on('message', (rawData) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawData.toString('utf8'));
        } catch {
          return;
        }

        // Check if this is a hello handshake
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          (parsed as { type?: string }).type === 'hello'
        ) {
          const helloResult = HandshakePayloadSchema.safeParse(parsed);
          if (!helloResult.success) {
            ws.close(4001, 'Invalid handshake payload');
            return;
          }
          const hello = helloResult.data;
          if (hello.token !== this.token) {
            ws.close(4003, 'Unauthorized bridge token');
            return;
          }

          // Arbitrate panel vs headless for the same backend
          const prevSession = this.router.getSession(hello.backend);
          if (prevSession && prevSession.id !== sessionId) {
            if (prevSession.clientRole === 'panel' && hello.clientRole === 'headless') {
              ws.send(
                JSON.stringify({
                  type: 'standby',
                  reason: 'panel_active',
                  backend: hello.backend
                })
              );
              ws.close(4002, 'Panel already active');
              return;
            }
            const oldWs = this.sockets.get(prevSession.id);
            this.sockets.delete(prevSession.id);
            const closeCode =
              hello.clientRole === 'panel' && prevSession.clientRole === 'headless' ? 4002 : 4000;
            oldWs?.close(closeCode, 'Replaced by newer connection');
          }

          registeredBackend = hello.backend;
          const now = new Date().toISOString();
          const session: ConnectedSession = {
            id: sessionId,
            backend: hello.backend,
            clientRole: hello.clientRole,
            extensionVersion: hello.extensionVersion,
            premiereVersion: hello.premiereVersion,
            capabilities: new Set(hello.capabilities),
            connectedAt: now,
            lastHeartbeatAt: now
          };

          this.sockets.set(sessionId, ws);
          this.router.register(session);
          ws.send(
            JSON.stringify({
              type: 'hello_ack',
              sessionId,
              backend: hello.backend,
              acceptedAt: now
            })
          );
          return;
        }

        // Otherwise, treat as BridgeResponse
        const respResult = BridgeResponseSchema.safeParse(parsed);
        if (!respResult.success) return;
        const resp = respResult.data;
        const pending = this.pending.get(resp.id);
        if (!pending) return;

        clearTimeout(pending.timer);
        this.pending.delete(resp.id);
        pending.resolve(resp);
      });

      ws.on('close', () => {
        this.sockets.delete(sessionId);
        if (registeredBackend) {
          this.router.unregister(registeredBackend, sessionId);
        }
      });

      ws.on('error', () => {
        // Handled by close
      });
    });
  }

  /**
   * Dispatches a JSON-RPC command to the selected Premiere Pro bridge.
   * SAFETY GUARANTEE: Mutating commands NEVER blindly retry on another backend after dispatch.
   */
  async call(
    method: string,
    params: Record<string, unknown> = {},
    options: DispatchOptions = {}
  ): Promise<DispatchResult> {
    const route = this.router.selectBackend(options.requiredCapability, options.preferredBackend);
    if (!route) {
      const anyConnected = this.router.listSessions().length > 0;
      return {
        ok: false,
        status: 'not_applied',
        error: {
          code: anyConnected ? 'CAPABILITY_UNAVAILABLE' : 'NOT_CONNECTED',
          message: anyConnected
            ? `No connected Premiere bridge supports capability "${options.requiredCapability}" (preferred=${options.preferredBackend ?? 'auto'}).`
            : 'No Premiere Pro bridge (UXP or CEP) is currently connected. Open Premiere Pro and ensure the Premiere Pro Studio bridge panel is active.'
        }
      };
    }

    const ws = this.sockets.get(route.session.id);
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      this.router.unregister(route.backend, route.session.id);
      return {
        ok: false,
        backend: route.backend,
        status: 'not_applied',
        error: {
          code: 'NOT_CONNECTED',
          message: `Bridge socket for "${route.backend}" is closed.`
        }
      };
    }

    const id = crypto.randomUUID();
    const requestPayload = BridgeRequestSchema.parse({
      jsonrpc: '2.0',
      id,
      method,
      params
    });

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const mutating = options.mutating ?? false;

    try {
      const response = await new Promise<BridgeResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Bridge call "${method}" timed out after ${timeoutMs}ms on ${route.backend}`));
        }, timeoutMs);

        this.pending.set(id, {
          resolve,
          reject,
          timer,
          backend: route.backend,
          method,
          mutating
        });

        ws.send(JSON.stringify(requestPayload), (err) => {
          if (err) {
            clearTimeout(timer);
            this.pending.delete(id);
            reject(err);
          }
        });
      });

      if (response.ok) {
        return {
          ok: true,
          backend: route.backend,
          status: 'verified',
          data: response.data
        };
      }

      const errCode = response.error?.code ?? 'EXECUTION_ERROR';
      // Non-mutating read or explicit CAPABILITY_UNAVAILABLE before mutation can safely fall back in 'auto' mode
      const canFallback =
        !mutating &&
        (options.preferredBackend ?? 'auto') === 'auto' &&
        route.backend === 'uxp' &&
        errCode === 'CAPABILITY_UNAVAILABLE' &&
        this.router.getSession('cep');

      if (canFallback) {
        return this.call(method, params, { ...options, preferredBackend: 'cep' });
      }

      return {
        ok: false,
        backend: route.backend,
        status: mutating && errCode !== 'CAPABILITY_UNAVAILABLE' ? 'failed' : 'not_applied',
        error: response.error ?? {
          code: 'EXECUTION_ERROR',
          message: `Unknown error executing ${method} on ${route.backend}`
        }
      };
    } catch (err) {
      // Timeout or socket drop after dispatch: NEVER blindly retry a mutating call!
      return {
        ok: false,
        backend: route.backend,
        status: mutating ? 'committed_unverified' : 'failed',
        error: {
          code: 'TIMEOUT',
          message: err instanceof Error ? err.message : String(err)
        }
      };
    }
  }

  async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sessionTimer) {
      clearInterval(this.sessionTimer);
      this.sessionTimer = null;
    }

    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('BridgeHub shutting down'));
      this.pending.delete(id);
    }

    for (const ws of this.sockets.values()) {
      ws.close(1001, 'Hub stopping');
    }
    this.sockets.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }

    if (this.shouldWriteSessionFile) {
      removeBridgeSession(process.pid, this.sessionFilePath);
    }
  }
}

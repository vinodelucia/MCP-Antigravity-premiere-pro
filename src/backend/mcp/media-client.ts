import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

interface PendingRpc {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class MediaWorkerClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<string, PendingRpc>();
  private readonly pythonExe: string;
  private readonly workerSrcDir: string;
  private readonly srcRootDir: string;

  constructor(options: { pythonExe?: string; workerSrcDir?: string; srcRootDir?: string } = {}) {
    this.pythonExe = options.pythonExe ?? process.env.PREMIERE_PYTHON_EXE ?? 'python';
    const here = path.dirname(fileURLToPath(import.meta.url));
    const repoRoot = path.resolve(here, '..', '..', '..');
    this.workerSrcDir =
      options.workerSrcDir ?? path.join(repoRoot, 'src', 'services', 'media-worker', 'src');
    this.srcRootDir = options.srcRootDir ?? path.join(repoRoot, 'src');
  }

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child;
    }

    const pythonPath = [this.workerSrcDir, this.srcRootDir, process.env.PYTHONPATH]
      .filter(Boolean)
      .join(path.delimiter);

    const child = spawn(this.pythonExe, ['-m', 'media_worker.server'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONPATH: pythonPath,
        PYTHONIOENCODING: 'utf-8'
      }
    });

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: { id?: string; ok?: boolean; data?: unknown; error?: string };
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (!parsed.id) return;
      const pend = this.pending.get(parsed.id);
      if (!pend) return;
      clearTimeout(pend.timer);
      this.pending.delete(parsed.id);
      if (parsed.ok) {
        pend.resolve(parsed.data);
      } else {
        pend.reject(new Error(parsed.error || 'Media worker RPC failed'));
      }
    });

    child.stderr.on('data', (chunk) => {
      process.stderr.write(`[media-worker] ${chunk.toString('utf8')}`);
    });

    child.on('exit', (code) => {
      this.child = null;
      for (const [id, pend] of this.pending.entries()) {
        clearTimeout(pend.timer);
        pend.reject(new Error(`Media worker exited unexpectedly with code ${code}`));
        this.pending.delete(id);
      }
    });

    this.child = child;
    return child;
  }

  async call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 300_000
  ): Promise<T> {
    const child = this.ensureStarted();
    const id = crypto.randomUUID();
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Media worker method "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer
      });

      child.stdin.write(payload, 'utf8', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  async stop(): Promise<void> {
    for (const [id, pend] of this.pending.entries()) {
      clearTimeout(pend.timer);
      pend.reject(new Error('MediaWorkerClient stopping'));
      this.pending.delete(id);
    }
    if (this.child && this.child.exitCode === null) {
      this.child.kill();
      this.child = null;
    }
  }
}

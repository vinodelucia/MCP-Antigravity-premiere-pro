import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface BridgeSessionInfo {
  port: number;
  token: string;
  pid: number;
  updatedAt: string;
}

export function getAppDataRoot(): string {
  if (process.env.PREMIERE_STUDIO_DATA_DIR) {
    return process.env.PREMIERE_STUDIO_DATA_DIR;
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'PremiereProStudioMCP');
}

export function getSessionFilePath(): string {
  return path.join(getAppDataRoot(), 'bridge-session.json');
}

export function createBridgeToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code !== 'ESRCH';
  }
}

export function loadOrCreateBridgeToken(dataRoot = getAppDataRoot()): string {
  const tokenPath = path.join(dataRoot, 'bridge-token');
  try {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 16) {
      return existing;
    }
  } catch {
    // Token file does not exist yet
  }
  const token = createBridgeToken();
  try {
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.writeFileSync(tokenPath, token, 'utf8');
  } catch {
    // Non-fatal if disk write fails; return in-memory token
  }
  return token;
}

export function writeBridgeSession(info: BridgeSessionInfo, sessionFilePath = getSessionFilePath()): void {
  fs.mkdirSync(path.dirname(sessionFilePath), { recursive: true });
  const tmpPath = `${sessionFilePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(info, null, 2), 'utf8');
  fs.renameSync(tmpPath, sessionFilePath);
}

export function readBridgeSession(sessionFilePath = getSessionFilePath()): BridgeSessionInfo | null {
  try {
    const raw = fs.readFileSync(sessionFilePath, 'utf8');
    const parsed = JSON.parse(raw) as BridgeSessionInfo;
    if (typeof parsed.port === 'number' && typeof parsed.token === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function removeBridgeSession(pid: number, sessionFilePath = getSessionFilePath()): void {
  const existing = readBridgeSession(sessionFilePath);
  if (existing && existing.pid === pid) {
    try {
      fs.unlinkSync(sessionFilePath);
    } catch {
      // Ignore cleanup race
    }
  }
}

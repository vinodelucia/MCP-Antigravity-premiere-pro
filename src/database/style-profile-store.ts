import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAppDataRoot } from '../auth/bridge-auth.js';
import { StyleProfileSchema, type StyleProfile } from '../backend/contracts/tools.js';

function getDefaultRepoStyleProfilesDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, 'seeds', 'style-profiles'),
    path.resolve(here, '..', '..', 'src', 'database', 'seeds', 'style-profiles')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[1];
}

export class StyleProfileStore {
  private readonly repoDir: string;
  private readonly localDir: string;
  private readonly checkpointDir: string;

  constructor(options: { repoDir?: string; localDir?: string; checkpointDir?: string } = {}) {
    this.repoDir = options.repoDir ?? getDefaultRepoStyleProfilesDir();
    this.localDir = options.localDir ?? path.join(getAppDataRoot(), 'style-profiles');
    this.checkpointDir = options.checkpointDir ?? path.join(getAppDataRoot(), 'style-checkpoints');
  }

  private readDirProfiles(dirPath: string, builtInDefault: boolean): StyleProfile[] {
    if (!fs.existsSync(dirPath)) return [];
    const out: StyleProfile[] = [];
    for (const file of fs.readdirSync(dirPath)) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dirPath, file), 'utf8'));
        out.push(StyleProfileSchema.parse({ builtIn: builtInDefault, ...raw }));
      } catch {
        // Ignore malformed style profile JSON
      }
    }
    return out;
  }

  list(): StyleProfile[] {
    const byId = new Map<string, StyleProfile>();
    for (const p of this.readDirProfiles(this.repoDir, true)) {
      byId.set(p.id, p);
    }
    for (const p of this.readDirProfiles(this.localDir, false)) {
      byId.set(p.id, p);
    }
    return Array.from(byId.values());
  }

  get(id: string): StyleProfile | undefined {
    return this.list().find((p) => p.id === id);
  }

  save(
    input: StyleProfile | (Omit<StyleProfile, 'builtIn'> & { builtIn?: boolean }),
    scope: 'local' | 'repo' = 'local'
  ): StyleProfile {
    const safeId = input.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    const profile = StyleProfileSchema.parse({
      ...input,
      id: safeId,
      builtIn: scope === 'repo'
    });
    const targetDir = scope === 'repo' ? this.repoDir : this.localDir;
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, `${safeId}.json`), JSON.stringify(profile, null, 2), 'utf8');
    return profile;
  }

  delete(id: string): boolean {
    const localFile = path.join(this.localDir, `${id}.json`);
    if (fs.existsSync(localFile)) {
      fs.unlinkSync(localFile);
      return true;
    }
    return false;
  }

  saveCheckpoint(sequenceName: string, snapshot: Record<string, unknown>): string {
    const slug = sequenceName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'active_sequence';
    fs.mkdirSync(this.checkpointDir, { recursive: true });
    const filePath = path.join(this.checkpointDir, `${slug}.json`);
    fs.writeFileSync(
      filePath,
      JSON.stringify({ sequenceName, savedAt: new Date().toISOString(), snapshot }, null, 2),
      'utf8'
    );
    return filePath;
  }

  loadCheckpoint(
    sequenceName: string
  ): { sequenceName: string; savedAt: string; snapshot: Record<string, unknown> } | undefined {
    const slug = sequenceName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'active_sequence';
    const filePath = path.join(this.checkpointDir, `${slug}.json`);
    if (!fs.existsSync(filePath)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        sequenceName: string;
        savedAt: string;
        snapshot: Record<string, unknown>;
      };
    } catch {
      return undefined;
    }
  }
}

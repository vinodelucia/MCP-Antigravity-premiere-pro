import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAppDataRoot } from '../auth/bridge-auth.js';
import { BrandKitSchema, type BrandKit } from '../backend/contracts/tools.js';

function getDefaultRepoBrandKitsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, 'seeds', 'brand-kits'),
    path.resolve(here, '..', '..', 'src', 'database', 'seeds', 'brand-kits')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[1];
}

export class BrandKitStore {
  private readonly repoDir: string;
  private readonly localDir: string;

  constructor(options: { repoDir?: string; localDir?: string } = {}) {
    this.repoDir = options.repoDir ?? getDefaultRepoBrandKitsDir();
    this.localDir = options.localDir ?? path.join(getAppDataRoot(), 'brand-kits');
  }

  private readDirKits(dirPath: string, builtInDefault: boolean): BrandKit[] {
    if (!fs.existsSync(dirPath)) return [];
    const out: BrandKit[] = [];
    for (const file of fs.readdirSync(dirPath)) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dirPath, file), 'utf8'));
        out.push(BrandKitSchema.parse({ builtIn: builtInDefault, ...raw }));
      } catch {
        // Ignore malformed kit JSON
      }
    }
    return out;
  }

  list(): BrandKit[] {
    const byId = new Map<string, BrandKit>();
    for (const kit of this.readDirKits(this.repoDir, true)) {
      byId.set(kit.id, kit);
    }
    for (const kit of this.readDirKits(this.localDir, false)) {
      byId.set(kit.id, kit);
    }
    return Array.from(byId.values());
  }

  get(id: string): BrandKit | undefined {
    return this.list().find((k) => k.id === id);
  }

  save(input: Omit<BrandKit, 'builtIn'>, scope: 'local' | 'repo' = 'local'): BrandKit {
    const safeId = input.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    const kit = BrandKitSchema.parse({ ...input, id: safeId, builtIn: scope === 'repo' });
    const targetDir = scope === 'repo' ? this.repoDir : this.localDir;
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, `${safeId}.json`), JSON.stringify(kit, null, 2), 'utf8');
    return kit;
  }

  delete(id: string): boolean {
    const localFile = path.join(this.localDir, `${id}.json`);
    if (fs.existsSync(localFile)) {
      fs.unlinkSync(localFile);
      return true;
    }
    return false;
  }
}

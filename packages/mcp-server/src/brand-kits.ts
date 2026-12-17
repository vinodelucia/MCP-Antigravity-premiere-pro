import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAppDataRoot } from '@premiere-studio/bridge-hub';
import { BrandKitSchema, type BrandKit } from '@premiere-studio/contracts';

function getDefaultRepoBrandKitsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '..', '..', '..', 'config', 'brand-kits');
}

export class BrandKitStore {
  private readonly repoDir: string;
  private readonly localDir: string;

  constructor(
    options: { repoDir?: string; localDir?: string } = {}
  ) {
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

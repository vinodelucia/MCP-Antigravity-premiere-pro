import fs from 'node:fs';
import path from 'node:path';
import { getAppDataRoot } from '../auth/bridge-auth.js';
import { MacroDefinitionSchema, type MacroDefinition } from '../backend/contracts/tools.js';

const BUILTIN_MACROS: MacroDefinition[] = [
  {
    id: 'youtube-talking-head-prep',
    name: 'YouTube Talking-Head Prep',
    description: 'Organiza bins padrão, cria snapshot na pasta Backups e inspeciona a sequência ativa.',
    builtIn: true,
    createdAt: '2026-12-22T00:00:00.000Z',
    steps: [
      {
        tool: 'project_assets',
        args: {
          action: 'organize_bins',
          bins: ['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS']
        }
      },
      { tool: 'premiere_backup', args: { action: 'snapshot' } },
      { tool: 'sequence_manage', args: { action: 'inspect' } }
    ]
  },
  {
    id: 'reels-9x16-pipeline',
    name: 'Reels / Shorts 9:16 Pipeline',
    description: 'Inspeciona sequência ativa e cria cópia vertical 1080x1920 pronta para Smart Reframe + legendas.',
    builtIn: true,
    createdAt: '2026-12-22T00:00:00.000Z',
    steps: [
      { tool: 'sequence_manage', args: { action: 'inspect' } },
      { tool: 'sequence_manage', args: { action: 'clone', width: 1080, height: 1920, activate: true } }
    ]
  },
  {
    id: 'podcast-audio-chain',
    name: 'Podcast Audio Prep',
    description: 'Cria backup da sequência na pasta Backups e inspeciona faixas de áudio.',
    builtIn: true,
    createdAt: '2026-12-22T00:00:00.000Z',
    steps: [
      { tool: 'premiere_backup', args: { action: 'snapshot' } },
      { tool: 'sequence_manage', args: { action: 'inspect' } }
    ]
  },
  {
    id: 'punch-in-zoom-cut',
    name: 'Punch-In Zoom Emphasis',
    description: 'Aplica zoom suave (100% -> 114%) no primeiro clipe de vídeo V1 para ênfase de gancho.',
    builtIn: true,
    createdAt: '2026-12-22T00:00:00.000Z',
    steps: [
      {
        tool: 'clip_motion',
        args: {
          action: 'auto_zoom',
          mode: 'single',
          trackIndex: 0,
          clipIndex: 0,
          targetScale: 114,
          zoomDurationSec: 0.35
        }
      }
    ]
  }
];

export class MacroStore {
  private readonly dir: string;

  constructor(dir = path.join(getAppDataRoot(), 'macros')) {
    this.dir = dir;
  }

  private ensureDir(): void {
    fs.mkdirSync(this.dir, { recursive: true });
  }

  list(): MacroDefinition[] {
    this.ensureDir();
    const custom: MacroDefinition[] = [];
    for (const file of fs.readdirSync(this.dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.dir, file), 'utf8'));
        custom.push(MacroDefinitionSchema.parse(raw));
      } catch {
        // Ignore malformed macro file
      }
    }
    const byId = new Map<string, MacroDefinition>();
    for (const m of BUILTIN_MACROS) byId.set(m.id, m);
    for (const m of custom) byId.set(m.id, m);
    return Array.from(byId.values());
  }

  get(id: string): MacroDefinition | undefined {
    return this.list().find((m) => m.id === id);
  }

  save(input: Omit<MacroDefinition, 'createdAt' | 'builtIn'>): MacroDefinition {
    this.ensureDir();
    const safeId = input.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    const macro = MacroDefinitionSchema.parse({
      ...input,
      id: safeId,
      builtIn: false,
      createdAt: new Date().toISOString()
    });
    fs.writeFileSync(path.join(this.dir, `${safeId}.json`), JSON.stringify(macro, null, 2), 'utf8');
    return macro;
  }

  delete(id: string): boolean {
    const filePath = path.join(this.dir, `${id}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  }
}

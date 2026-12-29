#!/usr/bin/env node
/**
 * Syncs the single-source Apple Glass UI assets (src/frontend/panel/)
 * into both Premiere Pro bridges (src/services/premiere-cep/ and src/services/premiere-uxp/).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const panelDir = path.join(repoRoot, 'src', 'frontend', 'panel');
const catalogPath = path.join(panelDir, 'commands-catalog.json');

const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const catalogBanner =
  '/* Auto-generated from src/frontend/panel/commands-catalog.json via infra/scripts/sync-panel-assets.mjs */\n';
const catalogJs = `${catalogBanner}window.PPRO_COMMANDS_CATALOG = ${JSON.stringify(parsed, null, 2)};\n`;

const targets = [
  path.join(repoRoot, 'src', 'services', 'premiere-cep'),
  path.join(repoRoot, 'src', 'services', 'premiere-uxp')
];

const staticAssets = ['panel-glass.css', 'panel-ui.js'];

for (const dir of targets) {
  fs.mkdirSync(dir, { recursive: true });
  for (const file of staticAssets) {
    fs.copyFileSync(path.join(panelDir, file), path.join(dir, file));
  }
  fs.writeFileSync(path.join(dir, 'commands-catalog.js'), catalogJs, 'utf8');
  console.log(
    `Synced Apple Glass panel (${parsed.commands.length} super-tools, ${parsed.workflows.length} workflows) -> ${path.relative(repoRoot, dir)}`
  );
}

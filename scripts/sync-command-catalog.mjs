import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalogPath = path.join(repoRoot, 'config', 'commands-catalog.json');
const raw = fs.readFileSync(catalogPath, 'utf8');
const parsed = JSON.parse(raw);

const banner = '/* Auto-generated from config/commands-catalog.json via scripts/sync-command-catalog.mjs */\n';
const jsContent = `${banner}window.PPRO_COMMANDS_CATALOG = ${JSON.stringify(parsed, null, 2)};\n`;

const targets = [
  path.join(repoRoot, 'extensions', 'cep-bridge', 'commands-catalog.js'),
  path.join(repoRoot, 'extensions', 'uxp-bridge', 'commands-catalog.js')
];

for (const target of targets) {
  fs.writeFileSync(target, jsContent, 'utf8');
  console.log(`Synced ${parsed.commands.length} commands -> ${path.relative(repoRoot, target)}`);
}

# Arquitetura do Sistema — Premiere Pro Studio MCP (`v3.1.0`)

Documento gerado via **Clean Blueprint (Reverse SDD — Etapas 1 e 2)** a partir da inspeção direta do repositório `c:\PROJETOS\MCP-Antigravity`.

---

## 1. Visão Geral e Camadas Limpas (*Cable Management*)

O sistema segue uma arquitetura **Hexagonal / Ports & Adapters** em 4 camadas, conectando o agente Antigravity ao Adobe Premiere Pro 2027+ (Windows) e a um worker local de IA/vídeo.

```text
+-------------------------------------------------------------------+
| 1. Interface / Cliente (Antigravity Plugin)                       |
|    antigravity-plugin/ (plugin.json, rules/AGENTS.md, 10 skills)  |
+---------------------------------+---------------------------------+
                                  | MCP over stdio (JSON-RPC)
                                  v
+-------------------------------------------------------------------+
| 2. Orquestração & Contratos (MCP Server + Contracts)              |
|    packages/mcp-server/ (52 tools, SafetyGuard, Stores)           |
|    packages/contracts/  (Zod schemas: time, bridge, tools)        |
+----------------+--------------------------------+-----------------+
                 |                                |
                 | WebSocket (127.0.0.1:37219)    | stdio JSON-RPC 2.0
                 v                                v
+--------------------------------+   +------------------------------+
| 3a. Roteamento de Ponte        |   | 3b. Worker de Mídia & IA     |
|     packages/bridge-hub/       |   |     packages/media-worker/   |
|     - hub.ts, auth.ts,         |   |     - Python 3.11+           |
|       router.ts                |   |     - FFmpeg, faster-whisper |
|     - UXP primary -> CEP       |   |     - OpenCV YuNet, ASS/RLE  |
+-------+----------------+-------+   +------------------------------+
        |                |
        v                v
+---------------+  +---------------+
| 4a. UXP Bridge|  | 4b. CEP Bridge|
| extensions/   |  | extensions/   |
| uxp-bridge/   |  | cep-bridge/   |
| (Manifest v5) |  | (CSXS 12/ES3) |
+---------------+  +---------------+
```

### Direção de Dependências
- `antigravity-plugin` → `packages/mcp-server` (via `mcp_config.json` stdio)
- `packages/mcp-server` → `packages/contracts`, `packages/bridge-hub`, `packages/media-worker` (via `media-client.ts`)
- `packages/bridge-hub` → `packages/contracts`
- `extensions/uxp-bridge` & `extensions/cep-bridge` → conectam-se como clientes WebSocket ao `BridgeHub` (`ws://127.0.0.1:37219`) usando token persistente (`%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json`).
- `config/commands-catalog.json` é a fonte única de verdade sincronizada para `extensions/cep-bridge/commands-catalog.js` e `extensions/uxp-bridge/commands-catalog.js` via `scripts/sync-command-catalog.mjs`.

---

## 2. Módulos e Responsabilidades Reais

| Camada / Pacote | Responsabilidade Principal | Arquivos-Chave |
| :--- | :--- | :--- |
| **`packages/contracts`** | Schemas Zod compartilhados (tempo, protocolo bridge, 52 tools, `BrandKitSchema`, `StyleProfileSchema`). | `src/time.ts`, `src/bridge.ts`, `src/tools.ts`, `src/index.ts` |
| **`packages/bridge-hub`** | Servidor WebSocket local, descoberta de sessão autorrecuperável, roteamento por `CapabilityId` (`uxp` → `cep`) sem retry cego de mutações. | `src/hub.ts`, `src/auth.ts`, `src/router.ts`, `src/index.ts` |
| **`packages/mcp-server`** | Servidor MCP stdio (`premiere-pro-studio` v3.1.0), registro de 52 tools por perfil (`core`, `standard`, `full`), `SafetyGuard` (backups em `Backups`, `dryRun`), stores locais. | `src/server.ts`, `src/registry.ts`, `src/safety.ts`, `src/media-client.ts`, `src/tools/*.ts` |
| **`packages/media-worker`** | Worker Python stdio JSON-RPC 2.0: transcrição `faster-whisper` (CUDA/CPU via FFmpeg WAV 16kHz), visão (YuNet, Split-Screen, Color Match), áudio (EBU R128, silêncios, multicam FFT), legendas alpha, viral/AutoRepeat PRO, FCPXML, style learning. | `src/media_worker/server.py`, `transcribe.py`, `vision.py`, `audio_analysis.py`, `captions.py`, `viral.py`, `style_learning.py` |
| **`extensions/uxp-bridge`** | Painel Apple Glass (Manifest v5) e ponte primária assíncrona no Premiere 25+/27+. | `main.js`, `panel-ui.js`, `commands-catalog.js`, `manifest.json` |
| **`extensions/cep-bridge`** | Painel Apple Glass (CSXS 12) e fallback completo via ExtendScript ES3 + QE DOM + Backups Drawer. | `host.jsx`, `client.js`, `panel-ui.js`, `commands-catalog.js`, `CSXS/manifest.xml` |
| **`config/`** | Catálogo mestre de 52 comandos e 10 fluxos; Brand Kits e Style Profiles portáteis. | `commands-catalog.json`, `brand-kits/*.json`, `style-profiles/*.json` |
| **`antigravity-plugin/`** | Regras always-on enxutas (`Hydrogen Low Ready`) e 10 playbooks sob demanda. | `plugin.json`, `rules/AGENTS.md`, `skills/*/SKILL.md` |

---

## 3. Contratos Críticos e Guardrails Obrigatórios

1. **ExtendScript estritamente ES3 (`extensions/cep-bridge/host.jsx`):**
   - Proibido `const`, `let`, arrow functions (`=>`), template literals, `class`, `import`/`export`, trailing commas e métodos ES5 (`map`, `forEach`, `filter`).
2. **Paridade 1:1 do Catálogo (52 Tools):**
   - Toda tool em `packages/mcp-server/src/tools/*.ts` deve existir em `config/commands-catalog.json`.
   - Qualquer alteração exige `node scripts/sync-command-catalog.mjs` para atualizar CEP e UXP.
3. **Integridade do Protocolo Stdio (JSON-RPC):**
   - Proibido escrever logs em `stdout` no `mcp-server` e no `media-worker` (`server.py` reforça uso exclusivo de `stderr`).
4. **Roteamento Seguro (`BridgeHub`):**
   - Mutações que falham ou expiram após despacho **nunca** sofrem retry automático no backend alternativo; retornam `status: "committed_unverified"` ou `"failed"`.
5. **Proteção de Sessão e Trilhas:**
   - Testes automatizados não devem sobrescrever `%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json` (`writeSessionFile: false` ou `PREMIERE_BRIDGE_NO_SESSION_FILE=1`).
   - `batch_keep_ranges` respeita trilhas travadas (`isLocked()`); overlays em `V2+` travam trilhas de áudio temporariamente.

---

## 4. Dívidas Técnicas e Riscos de Acoplamento Identificados

1. **Assimetria de cobertura UXP vs. CEP:**
   - `extensions/uxp-bridge/main.js` ainda depende do fallback `cep-bridge` (`host.jsx`) para escrita de efeitos, razor e transições. Evoluções de API da Adobe no UXP exigirão migração gradual sem quebrar a negociação de `CapabilityId`.
2. **Concentração de lógica no `host.jsx` (ES3):**
   - Por limitações do ExtendScript ES3 (ausência de módulos nativos modernos), `host.jsx` tende a concentrar aliases multilíngues (PT-BR/EN-US/ES), manipulação de QE DOM e proteção de trilhas em um único arquivo.
3. **Dependência de ambiente local Windows/PowerShell:**
   - Caminhos de descoberta e armazenamento usam `%LOCALAPPDATA%\PremiereProStudioMCP\`, e a execução de `npm` no ambiente atual pode esbarrar em `ExecutionPolicy` restrita para `.ps1` se não invocada com `-ExecutionPolicy Bypass` ou via `npm.cmd`.
4. **Sincronização manual do catálogo:**
   - A paridade entre `mcp-server`, `commands-catalog.json`, `cep-bridge` e `uxp-bridge` depende da execução de `scripts/sync-command-catalog.mjs` (embora validada por testes automatizados).

---

## 5. Pontos de Evolução Recomendados

1. **Specs por unidade antes de novas features:**
   - Manter o padrão `_sdd/03-SPECS/SPEC-*.md` ou adotar `docs/specs/<unidade>/{requirements.md,design.md,tasks.md}` para novas unidades.
2. **Modularização controlada de `host.jsx`:**
   - Caso `host.jsx` continue crescendo, considerar concatenação em build-time de fragmentos ES3 validados por lint ES3.
3. **Expansão gradual do `uxp-bridge`:**
   - Migrar capacidades do CEP para o UXP conforme o DOM do Premiere 2027+ expuser APIs estáveis, mantendo os mesmos contratos em `packages/contracts/src/bridge.ts`.

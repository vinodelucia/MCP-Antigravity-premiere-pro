# Premiere Pro Studio MCP v4.0 — Regras de Engenharia do Repositório

Consulte [docs/00-soul.md](docs/00-soul.md), [docs/02-architecture.md](docs/02-architecture.md) e [docs/03-api-contract.md](docs/03-api-contract.md) para a arquitetura modular completa.

## Guardrails Técnicos Obrigatórios

1. **ExtendScript estritamente ES3 (`src/services/premiere-cep/jsx/*.jsx` → `host.jsx`):**
   - NUNCA edite `host.jsx` manualmente; edite os 8 módulos em `src/services/premiere-cep/jsx/`.
   - NUNCA use `const`, `let`, arrow functions (`=>`), template literals (`` ` ``), `class`, `import`/`export`, trailing commas ou métodos ES5+ (`map`, `forEach`, `filter`).
   - Sempre rode `npm run build:jsx` (`HOST_JSX_ES3_ISSUES: NONE`).
2. **Paridade 1:1 das 26 Super-Tools MCP (≤ 28 Tools):**
   - Toda super-tool registrada em `src/backend/mcp/tools/*.ts` DEVE existir em `src/frontend/panel/commands-catalog.json`.
   - Sempre rode `npm run sync:panel` após alterar o catálogo ou a UI Apple Glass (`src/frontend/panel/`).
3. **Isolamento de Módulos:**
   - `src/frontend/` nunca acessa `src/database/` diretamente.
   - APIs externas (Pexels/Pixabay) vivem exclusivamente em `src/apis/stock_media.py`.
   - Autenticação e sessão da ponte vivem exclusivamente em `src/auth/bridge-auth.ts`.
4. **Integridade do Protocolo Stdio (JSON-RPC):**
   - Nunca escreva logs em `stdout` no MCP server (`src/backend/mcp/`) ou no `media-worker` Python (`src/services/media-worker/`). Use sempre `stderr`.
5. **Proteção de Sessão & Trilhas:**
   - Testes automatizados NUNCA devem sobrescrever o `%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json` ativo (use `writeSessionFile: false` ou `PREMIERE_BRIDGE_NO_SESSION_FILE=1`).
   - Proteja trilhas travadas (`isLocked()`) em `batch_keep_ranges` e trave trilhas de áudio ao inserir overlays de vídeo (`V2+`).
6. **Build & Reinstalação após Alterações:**
   - `npm run build`
   - `powershell -ExecutionPolicy Bypass -File infra/scripts/install-bridges.ps1`
   - `powershell -ExecutionPolicy Bypass -File infra/scripts/install-plugin.ps1`
   - `powershell -ExecutionPolicy Bypass -File infra/scripts/verify-env.ps1`

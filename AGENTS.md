# Premiere Pro Studio MCP — Regras de Engenharia do Repositório

Consulte [HANDOFF.md](HANDOFF.md) para o panorama completo da arquitetura, histórico e comandos de setup/teste.

## Guardrails Técnicos Obrigatórios

1. **ExtendScript estritamente ES3 (`extensions/cep-bridge/host.jsx`):**
   - NUNCA use `const`, `let`, arrow functions (`=>`), template literals (`` ` ``), `class`, `import`/`export`, trailing commas ou métodos ES5 (`map`, `forEach`, `filter`).
   - Sempre valide com o lint ES3 após editar `host.jsx`.
2. **Paridade 1:1 do Catálogo (52 Tools):**
   - Toda tool MCP registrada em `packages/mcp-server/src/tools/*.ts` DEVE existir em `config/commands-catalog.json`.
   - Sempre rode `node scripts/sync-command-catalog.mjs` após alterar o catálogo para sincronizar CEP e UXP (`commands-catalog.js`).
3. **Integridade do Protocolo Stdio (JSON-RPC):**
   - Nunca escreva logs em `stdout` no `mcp-server` ou no `media-worker` Python (use sempre `stderr`).
4. **Proteção de Sessão & Testes:**
   - Testes automatizados NUNCA devem sobrescrever o `%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json` ativo (use `writeSessionFile: false` ou `PREMIERE_BRIDGE_NO_SESSION_FILE=1`).
   - Sempre proteja trilhas travadas (`isLocked()`) em cortes em lote (`batch_keep_ranges`) e trave trilhas de áudio ao inserir overlays de vídeo (`V2+`).
5. **Reinstalação após Alterações:**
   - Após editar `extensions/` ou `antigravity-plugin/` ou buildar `packages/`, rode:
     - `powershell -ExecutionPolicy Bypass -File scripts/install-premiere-bridges.ps1`
     - `powershell -ExecutionPolicy Bypass -File scripts/install-antigravity-plugin.ps1`
     - `powershell -ExecutionPolicy Bypass -File scripts/verify-env.ps1`
6. **Regras Operacionais de Edição (Plugin Antigravity):**
   - As regras always-on usadas durante edições no Premiere ficam em `antigravity-plugin/rules/AGENTS.md` (mantido enxuto para economia de tokens no `Hydrogen Low`), com playbooks detalhados sob demanda em `antigravity-plugin/skills/`.

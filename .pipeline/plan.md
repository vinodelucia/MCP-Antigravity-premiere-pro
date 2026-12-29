# Plano de Execução — Premiere Pro Studio MCP v4.2

## Onda 0 — Ideação & FinOps (Concluída)
- Diff completo entre raiz `v3.1.0` e subpasta `MCP-Antigravity/` (`v4.1`).
- Fechamento de escopo: 26 super-tools, white-label 100% limpo, CI GitHub Actions, alinhamento UXP e DX PowerShell.

## Onda 1 — Descoberta & Arquitetura (Concluída)
- Consolidação de `docs/02-architecture.md` (ADRs 01–13) e `docs/03-api-contract.md` (26 super-tools + matriz exata UXP/CEP).

## Onda 2 — Julgamento (`If/Else` Gate)
- Auditar coerência entre `01-briefing-mvp.md`, `02-architecture.md`, `03-api-contract.md` e os arquivos reais na subpasta `MCP-Antigravity/`.
- Emitir veredito `APROVADO` ou `REVISAR`.

## Onda 3 — Construção Modular & Migração Segura
1. **Backup Git:** criar tag `v3.1.0-legacy` no commit atual da raiz (`71b4230`).
2. **Promoção v4.1 → Raiz:** mover/copiar `src/`, `tests/`, `infra/`, `antigravity-plugin/`, `docs/05-lessons-learned.md`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `AGENTS.md`, `HANDOFF.md` da subpasta `MCP-Antigravity/` para a raiz.
3. **Limpeza:** remover diretórios legados da v3.1 (`packages/`, `extensions/`, `config/`, `scripts/`, `_sdd/`, `tsconfig.base.json`, `docs/ARCHITECTURE.md`) e a subpasta temporária `MCP-Antigravity/`.
4. **White-Label 100% Limpo:**
   - Renomear `contabilidade-facilitada-anuncios.json` → `corporate-ads-pro.json` (brand kit + style profile).
   - Renomear `anuncios-rota-rt.json` → `high-retention-ads.json` e `rota-rt-user-style.json` → `high-retention-ads-style.json`.
   - Renomear `CF_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr` → `Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr`.
   - Limpar referências textuais em seeds, `05-lessons-learned.md`, `delivery-qc-and-brand/SKILL.md`, `infra/scripts/*`, `tests/ts/mcp-supertools.test.ts` e `antigravity-plugin/`.
5. **Evoluções v4.2:**
   - Ajustar `probeCapabilities()` em `src/services/premiere-uxp/main.js` (`project.read`, `sequence.read`).
   - Atualizar `infra/scripts/setup-machine.ps1` para usar `npm.cmd`.
   - Atualizar versões para `4.2.0` (`package.json`, `antigravity-plugin/plugin.json`, `src/backend/mcp/server.ts`).
   - Criar `.github/workflows/ci.yml` (ES3 lint + build + Vitest + Python `unittest`).
   - Atualizar `README.md` (inglês · GitHub Aesthetic) para a **v4.2** (26 Super-Tools, Rack Architecture, badge CI) preservando `LICENSE` (MIT).
6. **Validação:** `npm.cmd run build`, `npm.cmd test`, Python `unittest`.

## Onda 4 — Auditoria QA (`While Loop`) & Handoff
- Auditoria estática (0 menções a clientes, 0 segredos, isolamento de camadas, 0 erros ES3).
- Smoke test live MCP stdio (`initialize` + `tools/list` → 26/26 tools, 0 bytes extras em `stdout`).
- Instalar bridges (`infra/scripts/install-bridges.ps1`), plugin (`infra/scripts/install-plugin.ps1`) e rodar `infra/scripts/verify-env.ps1`.
- Atualizar `docs/04-handoff.md`, `.pipeline/budget.md` e `.pipeline/state.json` (`PRONTO_PARA_HANDOFF`).

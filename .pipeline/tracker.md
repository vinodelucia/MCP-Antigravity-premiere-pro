# Tracker — Premiere Pro Studio MCP v4.2

## Épico 0 — Ideação & FinOps (Onda 0)
- [x] Comparar raiz `v3.1.0` vs. subpasta `MCP-Antigravity/` (`v4.1`)
- [x] Definir `docs/00-soul.md` e `docs/01-briefing-mvp.md`
- [x] Criar `.pipeline/budget.md`, `.pipeline/state.json` e `.pipeline/tracker.md`

## Épico 1 — Arquitetura & Contratos (Onda 1)
- [x] Consolidar `docs/02-architecture.md` (Rack v4.2 + ADRs 01–13)
- [x] Consolidar `docs/03-api-contract.md` (26 super-tools + matriz exata UXP vs. CEP + white-label)
- [x] Gerar `.pipeline/plan.md`

## Épico 2 — Gate do Juiz (Onda 2)
- [x] Auditar coerência entre Briefing, Arquitetura, Contrato e código-fonte (26 tools, 10 workflows, 8 módulos ES3, 19 arquivos p/ white-label)
- [x] Emitir veredito: **`APROVADO`**

## Épico 3 — Construção & Evolução v4.2 (Onda 3)
- [x] Criar tag `v3.1.0-legacy` no Git
- [x] Promover `src/`, `tests/`, `infra/`, `antigravity-plugin/`, `docs/05-lessons-learned.md` para a raiz e limpar legado + subpasta `MCP-Antigravity/`
- [x] Aplicar white-label 100% limpo (`0` ocorrências residuais)
- [x] Aplicar evoluções v4.2: `probeCapabilities()` exato no UXP, `npm.cmd` em `infra/scripts/`, versão `4.2.0`, `.github/workflows/ci.yml`
- [x] Atualizar `README.md` (inglês GitHub Aesthetic) preservando `LICENSE` (MIT)
- [x] Rodar `build:jsx` (lint ES3), `sync:panel`, `build`, `tests/ts` (17/17) e `tests/py` (12/12)

## Épico 4 — Auditoria QA & Handoff (Onda 4)
- [x] Auditoria adversarial (`0` violações `frontend→database`, `0` segredos, `0` bytes não-JSON-RPC em stdout, `26/26` live tools `v4.2.0`)
- [x] Instalar bridges Premiere + preset AME + plugin Antigravity `v4.2.0` e validar `verify-env.ps1`
- [x] Atualizar `docs/04-handoff.md`, `.pipeline/budget.md` e `.pipeline/state.json` (`PRONTO_PARA_HANDOFF`)

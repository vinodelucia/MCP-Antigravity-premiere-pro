# 01 — Briefing do MVP (Premiere Pro Studio MCP v4.2)

## 1. Público-Alvo & Proposta de Valor
- **Editores e criadores no Adobe Premiere Pro 2025/2027 (Windows)** que buscam automação audiovisual cirúrgica com IA (YouTube/Educativo, Podcasts, Reels/Shorts e Anúncios/VSLs).
- **Engenheiros e recrutadores (Portfólio GitHub):** repositório limpo, modular, documentado em inglês com arquitetura clara, testes automatizados e setup em 1 comando.

---

## 2. Escopo Fechado da v4.2 (O que DEVE entregar)

### A. Unificação & Arquitetura ("Rack embaixo da Mesa")
1. Criar tag Git `v3.1.0-legacy` no commit atual da raiz antes da Onda 3.
2. Promover toda a arquitetura `v4.1` de `MCP-Antigravity/` para a raiz:
   - `src/{frontend,backend,database,apis,auth,services}`
   - `tests/{ts,py}`
   - `infra/{presets,scripts}`
   - `antigravity-plugin/` (v4.2 com 10 skills e `rules/AGENTS.md` enxuto)
   - `docs/05-lessons-learned.md` e ativos treinados (`6 Brand Kits`, `2 Style Profiles`, `face_detection_yunet_2023mar.onnx`, preset AME `.epr`).
3. Remover completamente o legado v3.1 (`packages/`, `extensions/`, `config/`, `scripts/`, `_sdd/`, `tsconfig.base.json`, `docs/ARCHITECTURE.md`) e a subpasta temporária `MCP-Antigravity/`.

### B. Evoluções Técnicas v4.2
1. **Alinhamento UXP vs. CEP (`src/services/premiere-uxp/main.js`):** ajustar `probeCapabilities()` para anunciar apenas as capabilities realmente implementadas em `handleRpc` (`project.read`, `sequence.read`), eliminando falhas/roundtrips desnecessários antes do fallback CEP.
2. **DX Windows PowerShell (`infra/scripts/setup-machine.ps1` e `package.json`):** usar `npm.cmd` em scripts PowerShell e garantir `build:jsx` + `sync:panel` + `tsc` sem bloqueios de `ExecutionPolicy`.
3. **Portfólio & Documentação (`README.md` + `LICENSE`):** manter `LICENSE` (MIT) e atualizar `README.md` em inglês (GitHub Aesthetic) refletindo a **v4.2**, as **26 Super-Tools**, arquitetura Rack e setup rápido.
4. **Validação Completa & Instalação Local:** build limpo, testes TS (Vitest) + Python (`unittest`), live smoke test MCP stdio (26/26 tools, 0 bytes não-JSON-RPC em stdout), reinstalação de bridges + plugin Antigravity v4.2 e `verify-env.ps1` verde.

---

## 3. Fora do Escopo da v4.2 (Explícito — Anti Over-Engineering)
- Suporte a macOS ou Linux (foco exclusivo em Windows 10/11 + Premiere Pro).
- Reescrita de escrita de efeitos/razor/transições em UXP puro (mantém CEP como fallback confiável onde o UXP da Adobe ainda é limitado).
- Adição de novas tools além das 26 super-tools (manter estritamente abaixo do teto de 29 tools).
- Banco de dados remoto (Postgres/Supabase) ou interface web fora do Premiere Pro.
- Push automático para o GitHub sem confirmação final do usuário na Onda 4.

---

## 4. Critérios de Aceitação (Definition of Done)
1. **26/26 super-tools** registradas, validadas em smoke test stdio JSON-RPC (0 bytes extras em `stdout`) e sincronizadas 1:1 com o painel Apple Glass (CEP + UXP).
2. **8 módulos ES3** compilando em `host.jsx` com **0 erros de lint ES3**.
3. `probeCapabilities()` do UXP refletindo com exatidão as capabilities suportadas por `handleRpc`.
4. **100% dos testes passando** (`tests/ts/` via Vitest + `tests/py/` via `unittest`).
5. `infra/scripts/verify-env.ps1` 100% verde com plugin `v4.2.0` instalado e subpasta `MCP-Antigravity/` removida.
6. `docs/04-handoff.md` atualizado e `.pipeline/state.json` em `PRONTO_PARA_HANDOFF`.

# 02 — Arquitetura do Sistema (Premiere Pro Studio MCP v4.2)

## 1. Visão Geral ("Rack embaixo da Mesa")

```mermaid
flowchart LR
  AG["Antigravity (Chat / LLM)"] -- "MCP Stdio (26 Super-Tools)" --> MCP["src/backend/mcp (Server & Tools)"]
  MCP --> AUTH["src/auth (Token & Session Discovery)"]
  MCP --> DB["src/database (BrandKits, StyleProfiles, Macros, Checkpoints)"]
  MCP --> HUB["src/backend/bridge (BridgeHub WS 127.0.0.1:37219)"]
  MCP -- "Stdio JSON-RPC" --> PY["src/services/media-worker (Python CUDA/FFmpeg/OpenCV)"]
  PY --> APIS["src/apis (Pexels / Pixabay Stock Clients)"]
  HUB -- "Primary WS (Read)" --> UXP["src/services/premiere-uxp (UXP Manifest v5)"]
  HUB -- "Fallback WS (Full R/W)" --> CEP["src/services/premiere-cep (CSXS 12 + Modular ES3 host.jsx)"]
  UI["src/frontend/panel (Apple Glass UI v4)"] --> CEP
  UI --> UXP
```

---

## 2. Mapa Definitivo de Pastas (`v4.2`)

```text
MCP-Antigravity/
├── .github/workflows/ci.yml         # CI automático (ES3 lint, tsc, Vitest, Python unittest)
├── .pipeline/                       # Memória viva da fábrica (state, plan, tracker, budget)
├── docs/                            # Specs executáveis (00-soul .. 05-lessons-learned)
├── src/
│   ├── auth/                        # Token persistente, bridge-session.json, checagem de PID vivo
│   │   └── bridge-auth.ts
│   ├── database/                    # Persistência JSON local + seeds portáveis white-label
│   │   ├── brand-kit-store.ts
│   │   ├── style-profile-store.ts
│   │   ├── macro-store.ts
│   │   └── seeds/
│   │       ├── brand-kits/          # default-reels-br, youtube-editorial, podcast-pro, vsl-ads-performance, high-retention-ads, corporate-ads-pro
│   │       └── style-profiles/      # high-retention-ads-style, corporate-ads-pro
│   ├── apis/                        # Integrações externas isoladas (sem acoplamento ao core)
│   │   └── stock_media.py           # Clientes HTTP stdlib para Pexels e Pixabay + cache em disco
│   ├── backend/                     # Core TypeScript (ESM NodeNext)
│   │   ├── contracts/               # Schemas Zod compartilhados (time, bridge, tools)
│   │   ├── bridge/                  # BridgeHub WS, CapabilityRouter, SafetyGuard
│   │   └── mcp/                     # Registry, zodToJsonSchema, MediaWorkerClient, Server & 26 Super-Tools
│   ├── frontend/                    # Interface Apple Glass v4 (fonte única p/ CEP e UXP)
│   │   └── panel/                   # panel-glass.css, panel-ui.js, commands-catalog.json
│   └── services/
│       ├── media-worker/            # Python >= 3.11 (29 métodos JSON-RPC + YuNet ONNX)
│       ├── premiere-cep/            # Extensão CEP (CSXS 12 + 8 módulos ES3 em jsx/ -> host.jsx)
│       └── premiere-uxp/            # Plugin UXP Manifest v5 (probeCapabilities exato)
├── antigravity-plugin/              # Bundle instalável no Antigravity (plugin.json v4.2.0, rules/AGENTS.md, 10 skills/)
├── tests/                           # Testes isolados (TS Vitest + Python unittest + ES3 lint + 26/26 parity)
├── infra/
│   ├── presets/                     # Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr
│   └── scripts/                     # build-cep-jsx.mjs, sync-panel-assets.mjs, setup-machine.ps1 (npm.cmd), install-*, verify-env.ps1
├── .env.example
├── LICENSE                          # MIT
├── AGENTS.md
└── README.md                        # Inglês · GitHub Aesthetic (Portfólio)
```

---

## 3. Regras de Isolamento & Design Patterns Aplicados
1. **Separation of Concerns (SoC):** `src/frontend/` nunca acessa `src/database/` nem disco diretamente; comunica-se apenas via callbacks injetados pelo transport (`client.js` / `main.js`).
2. **Repository / Adapter Pattern:** Persistência isolada em `src/database/*-store.ts`; APIs externas (Pexels/Pixabay) isoladas em `src/apis/stock_media.py`.
3. **Strategy / Capability Routing:** `CapabilityRouter` roteia por `CapabilityId` (`uxp` primário onde suportado → `cep` fallback sem retry cego de mutações).
4. **Fail-Fast & Early Return:** Validação Zod na entrada de todas as 26 super-tools + `pproEnsureActiveSequence(seq)` antes de qualquer acesso QE DOM em `host.jsx`.
5. **Single Source of Truth:** `src/frontend/panel/` gera assets para CEP e UXP via `sync-panel-assets.mjs`; `src/services/premiere-cep/jsx/*.jsx` gera `host.jsx` com lint ES3 automático via `build-cep-jsx.mjs`.

---

## 4. ADRs Curtos (Decisões Arquiteturais)
- **ADR-01 — 26 Super-Tools MCP:** Consolida 52 capacidades em 26 tools orientadas por `action` (abaixo do teto de 29 tools do Antigravity, -45% tokens fixos).
- **ADR-02 — Build TypeScript Único (`tsconfig.json` → `dist/`):** Elimina overhead de 3 workspaces internos e acelera setup/CI.
- **ADR-03 — ExtendScript Modular Compilado em ES3:** 8 módulos curtos em `jsx/` compilados em `host.jsx` com lint ES3 automático (`0 issues`).
- **ADR-04 — Decodificação de Áudio FFmpeg → NumPy:** Evita falhas do PyAV no Python 3.12/3.13 mantendo CUDA 12 (`float16`) e fallback CPU (`int8`).
- **ADR-05 — UXP-Primary com Fallback CEP Seguro (`never-blind-retry`):** Mutações nunca retentam às cegas após timeout (`committed_unverified`).
- **ADR-06 — Proteção de Trilhas Travadas & Áudio em V2+:** `batch_keep_ranges` pula trilhas travadas; inserções em `V2+` travam áudio e restauram em `finally`.
- **ADR-07 — Persistência Local JSON + Seeds Versionáveis:** Dispensa banco externo e mantém portabilidade total entre máquinas Windows.
- **ADR-08 — Fonte Única Apple Glass UI (CEP & UXP):** Elimina divergência visual entre painéis.
- **ADR-09 — AutoSFX Local + Síntese FFmpeg Fallback:** Funciona out-of-the-box sem acervo externo obrigatório.
- **ADR-10 — Progressive Disclosure:** `antigravity-plugin/rules/AGENTS.md` enxuto + 10 skills sob demanda.
- **ADR-11 — White-Label 100% Limpo para Portfólio:** Todos os seeds e presets são anonimizados (`corporate-ads-pro`, `high-retention-ads`, `Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr`), mantendo 100% dos parâmetros técnicos validados em produção.
- **ADR-12 — Probe Exato de Capabilities no UXP:** `probeCapabilities()` em `src/services/premiere-uxp/main.js` anuncia apenas `project.read` e `sequence.read` (efetivamente implementadas em `handleRpc`), evitando roundtrips desnecessários antes do fallback CEP.
- **ADR-13 — CI Automatizado & DX PowerShell:** `.github/workflows/ci.yml` valida ES3 lint + TypeScript + Vitest + Python `unittest` em cada push; scripts `.ps1` usam `npm.cmd` para evitar bloqueios de `ExecutionPolicy`.

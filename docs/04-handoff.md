# 04 — Handoff Final (Premiere Pro Studio MCP v4.2)

**Status:** `PRONTO_PARA_HANDOFF` · **Versão:** `4.2.0` · **Backup legado:** tag Git `v3.1.0-legacy`

---

## 1. O Que É
O **Premiere Pro Studio MCP v4.2** é um servidor MCP + ponte híbrida **UXP (Read) → CEP ES3 Modular (Full R/W)** + painel **Apple Glass v4** + worker local **Python CUDA/FFmpeg/OpenCV** que dá ao Antigravity controle cirúrgico, seguro e econômico sobre o **Adobe Premiere Pro 2025/2027 (Windows)**.

A consolidação `v4.2` unifica 100% das capacidades em **exatamente 26 super-tools MCP** (~45% menos tokens fixos de schema), com **100% de anonimização white-label** para portfólio público, **roteamento UXP exato**, **CI automático no GitHub Actions** e todas as **7 correções de produção** documentadas em [05-lessons-learned.md](05-lessons-learned.md).

---

## 2. Evidências de QA (Onda 4 — Passou na 1ª Tentativa)
| Verificação | Resultado |
| :--- | :--- |
| **Build ES3 modular (`npm.cmd run build:jsx`)** | ✅ 8 módulos em `src/services/premiere-cep/jsx/*.jsx` → `host.jsx` (33 handlers · `HOST_JSX_ES3_ISSUES: NONE`) |
| **Sync Painel Apple Glass v4 (`npm.cmd run sync:panel`)** | ✅ 26 super-tools + 10 fluxos sincronizados para CEP e UXP |
| **Compilação TypeScript (`tsc -p tsconfig.json`)** | ✅ 0 erros (`dist/backend/mcp/index.js`) |
| **Smoke Test Live MCP Stdio (`initialize` + `tools/list`)** | ✅ Versão `4.2.0`, **26/26** super-tools válidas, **0** bytes não-JSON-RPC em `stdout` |
| **Testes TypeScript (Vitest)** | ✅ **17/17** passaram (`tests/ts/{contracts,bridge,mcp-supertools}.test.ts`) |
| **Testes Python (`unittest`)** | ✅ **12/12** passaram (`tests/py/test_worker.py`, incl. validação alpha `qtrle argb` e `src/apis/stock_media.py`) |
| **Auditoria de Isolamento, Segredos & White-Label** | ✅ `0` violações `frontend→database`, `0` segredos hardcoded, `0` referências de clientes |
| **Instalação & Verificação Local (`verify-env.ps1`)** | ✅ Bridges CEP/UXP + Preset AME `Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr` + Plugin Antigravity `premiere-pro-studio v4.2.0` verificados |

---

## 3. Como Rodar do Zero (Novo PC Windows)

### Pré-requisitos
- **Windows 10/11** com **Adobe Premiere Pro 2025/2027**
- **Node.js `>= 20`**, **Python `>= 3.11`** e **FFmpeg** no `PATH` (`winget install Gyan.FFmpeg`)
- GPU NVIDIA CUDA opcional (auto-detectada; notebooks CPU-only usam fallback `int8` automático)

### Comandos Exatos (3 passos)
```powershell
# 1. Instalar dependências, compilar ES3/TS, instalar bridges Premiere, preset AME e plugin Antigravity
powershell -ExecutionPolicy Bypass -File infra/scripts/setup-machine.ps1

# 2. Rodar bateria completa de testes (sem tocar na bridge-session.json ativa)
$env:PREMIERE_BRIDGE_NO_SESSION_FILE="1"; npm.cmd test
$env:PYTHONPATH="src\services\media-worker\src;src"; python -m unittest discover -s tests\py -v

# 3. Abrir Adobe Premiere Pro -> Janela -> Extensões -> "Premiere Studio MCP"
#    No Antigravity -> Plugins -> recarregar "premiere-pro-studio" (v4.2.0)
```

### Copiar para Outro PC
- Gerar ZIP portátil: `powershell -ExecutionPolicy Bypass -File infra/scripts/export-zip.ps1`
- Ignorar na cópia: `node_modules/`, `dist/`, `.venv/`, `__pycache__/`. Preservar `src/services/media-worker/models/face_detection_yunet_2023mar.onnx` (0,22 MB).

---

## 4. Mapa dos Módulos (`src/`)
- `src/auth/bridge-auth.ts` — token persistente, `bridge-session.json` atômico e checagem de PID vivo.
- `src/database/` — `BrandKitStore`, `StyleProfileStore`, `MacroStore` + `seeds/` white-label (6 Brand Kits + 2 Style Profiles: `high-retention-ads-style` e `corporate-ads-pro`).
- `src/apis/stock_media.py` — clientes HTTP stdlib isolados para Pexels/Pixabay com cache local.
- `src/backend/contracts/` — ticks Premiere (`254016000000/s`), SMPTE e schemas Zod.
- `src/backend/bridge/` — `BridgeHub` WS (`127.0.0.1:37219`), `CapabilityRouter` (UXP→CEP), `SafetyGuard`.
- `src/backend/mcp/` — `server.ts` (`v4.2.0`), `registry.ts`, `media-client.ts` e as **26 Super-Tools**.
- `src/frontend/panel/` — fonte única Apple Glass v4 (`panel-glass.css`, `panel-ui.js`, `commands-catalog.json`).
- `src/services/` — `media-worker/` (29 métodos Python JSON-RPC), `premiere-cep/` (8 módulos ES3 → `host.jsx`), `premiere-uxp/` (Manifest v5 com `probeCapabilities()` exato).
- `.github/workflows/ci.yml` — CI automático (ES3 lint + `tsc` + Vitest + Python `unittest`).

---

## 5. Dúvidas `🟡` & Próximos 3 Passos
- **Dúvidas `🟡` em aberto:** nenhuma.
1. **Commit + Tag `v4.2.0` + Push para o GitHub** (`main` + tags) para publicar a v4.2 e ativar o workflow de CI no repositório de portfólio.
2. **Recarregar o plugin `premiere-pro-studio` (`v4.2.0`)** no Antigravity (ou abrir nova conversa) e reabrir o painel **Premiere Studio MCP** no Premiere Pro.
3. **Adicionar screenshots/GIFs reais do painel Apple Glass** no `README.md` quando estiver gravando um projeto de demonstração no Premiere Pro.

# HANDOFF — Premiere Pro Studio MCP (v3.1.0)

Documento de transferência completo para continuar o desenvolvimento e o uso do **Premiere Pro Studio MCP** em outro computador com outra instalação do Antigravity.

---

## 1. Objetivo, Arquitetura e Estrutura do Projeto

### Objetivo
Dar ao **Antigravity** controle total, seguro e econômico em tokens sobre o **Adobe Premiere Pro 2027 (v27.0+)** no Windows (portátil entre workstations NVIDIA CUDA e notebooks CPU-only), unindo automação nativa da timeline com processamento local de IA/FFmpeg/OpenCV/Whisper e um painel visual **Apple Glass** dentro do Premiere.

### Arquitetura (4 Camadas)
```text
Antigravity (Chat / LLM)
   │  MCP over stdio (JSON-RPC)
   ▼
packages/mcp-server (Node/TS · 52 tools · SafetyGuard · BrandKitStore · StyleProfileStore · MacroStore)
   ├──▶ packages/media-worker (Python 3.11+ stdio JSON-RPC · faster-whisper CUDA/CPU · FFmpeg · OpenCV YuNet)
   └──▶ packages/bridge-hub (WebSocket local 127.0.0.1:37219 · token persistente · UXP primary -> CEP fallback)
           ├──▶ extensions/uxp-bridge (Manifest v5 · Apple Glass UI)
           └──▶ extensions/cep-bridge (CSXS 12 · host.jsx ES3 · QE DOM · Apple Glass UI + Backups Drawer)
```

### Estrutura de Pastas Principais
- `_sdd/` — Spec-Driven Development completo (`00-PRD.md`, `01-ARCHITECTURE.md`, `02-CONTRACTS.md`, `04-TRACEABILITY.md` e `03-SPECS/SPEC-01` até `SPEC-11`).
- `packages/contracts/` — Schemas Zod compartilhados (`time.ts`, `bridge.ts`, `tools.ts` incluindo `BrandKitSchema` e `StyleProfileSchema`).
- `packages/bridge-hub/` — Servidor WebSocket local (`hub.ts`), descoberta de sessão autorrecuperável (`auth.ts`), roteamento por capacidades (`router.ts`) e broadcast de progresso ao vivo (`emitProgress`).
- `packages/mcp-server/` — Servidor MCP v3.1 com **52 tools** registradas em `src/tools/{system,project,timeline,effects,color-audio,ai-autocut,macros}.ts`, `safety.ts` (backups automáticos na pasta `Backups` e `dryRun`), `brand-kits.ts`, `style-profiles.ts`, `macros.ts` e `media-client.ts`.
- `packages/media-worker/` — Worker Python local:
  - `transcribe.py` (`faster-whisper` com registro de DLLs NVIDIA CUDA 12, decodificação FFmpeg 16kHz ignorando PyAV 19, fallback CPU `int8`, glossário `initial_prompt`, `find_phrase_boundaries` com normalização Unicode NFKD).
  - `audio_analysis.py` (`detect_silences` com janela `startSec/endSec`, `analyze_loudness` EBU R128, `detect_beats`, `analyze_podcast_speakers`, `sync_multicam_audio` via FFT, `detect_black_frames`).
  - `vision.py` (`smart_reframe_track` YuNet + fallback saliência + modo **Split-Screen 2 pessoas** em 9:16/4:5, `detect_scenes`, `extract_frames` com `contactSheet` + safe zones, `compute_color_match` CIE LAB/HSV).
  - `captions.py` (5 estilos ASS: `hormozi_pop`, `karaoke_highlight`, `box_bounce`, `minimal_editorial`, `cinema_fade`, customização de fonte/cor hex/margemV + render ProRes 4444 / QuickTime RLE com canal alpha).
  - `broll.py` (planejador sem stopwords PT-BR/EN + indexador local + Pexels/Pixabay API com cache).
  - `sfx.py` (resolvedor de biblioteca local + síntese FFmpeg de `whoosh`, `pop`, `subtle_click`, `riser`, `beep`).
  - `viral.py` (**AutoRepeat PRO** multi-take + *retake cues* + recomeço intra-segmento por palavra, `detect_filler_words`, `score_viral_candidates`, `build_stringout_plan` com `hookRange`/`excludeRanges`/`orderedRanges`).
  - `publish.py` (seleção de thumbnails por nitidez + YuNet, capítulos YouTube `00:00`, hashtags e `ENTREGA_<slug>.md`).
  - `style_learning.py` (Style DNA Extractor + Diff pós-revisão manual + merge EMA).
  - `fcpxml.py` (gerador `xmeml v4` nativo do Premiere para cortes massivos).
  - `models/face_detection_yunet_2023mar.onnx` (232 KB — já incluído no projeto!).
- `extensions/cep-bridge/` & `extensions/uxp-bridge/` — Painéis do Premiere com estética **Apple Glass** (Dark/Light, 52 comandos pesquisáveis, 10 fluxos guiados, barra de progresso ao vivo, botão **Backups** com restauração/clonagem em 1 clique).
- `config/` —
  - `commands-catalog.json` (fonte única de verdade dos 52 comandos e 10 fluxos).
  - `brand-kits/` (presets portáteis em JSON: `default-reels-br.json`, `youtube-editorial.json`, `podcast-pro.json`, `vsl-ads-performance.json`, **`anuncios-rota-rt.json`**).
  - `style-profiles/` (perfis aprendidos sincronizados no repo: **`rota-rt-user-style.json`** com 92% de confiança e regras calibradas do usuário).
- `antigravity-plugin/` — Plugin completo do Antigravity (`plugin.json` v3.1.0, `rules/AGENTS.md`, `assets/logo.svg` e 9 Skills em `skills/`: `rough-cut`, `smart-reframe`, `animated-captions`, `viral-clips`, `color-and-audio`, `project-and-motion`, `delivery-qc-and-brand`, `common-recipes`, `editorial-standards`, `premiere-troubleshooting`).
- `scripts/` — Instaladores portáteis Windows (`setup-machine.ps1`, `install-premiere-bridges.ps1`, `install-antigravity-plugin.ps1`, `verify-env.ps1`, `sync-command-catalog.mjs`).

---

## 2. O Que Já Foi Implementado, Testado e Decisões Técnicas

### Estado Atual (v3.1.0 — Tudo Validado)
- **52 MCP tools** registradas e com teste automático de paridade 1:1 contra `config/commands-catalog.json`.
- **19/19 testes TypeScript (Vitest)** passando (`contracts`, `bridge-hub`, `mcp-server`).
- **11/11 testes Python (unittest)** passando (`media-worker`, cobrindo FFmpeg, Whisper/NFKD, Smart Reframe single & split-screen, legendas alpha, AutoRepeat PRO, AutoB-Roll, AutoSFX, Color Match, Publish Package e Style Learning).
- **Testado ao vivo no Adobe Premiere Pro 27.0.0 (PT-BR):** conexão CEP + QE DOM ativa, cortes reais por frase, aprendizado de estilo em 6 sessões de diff reais (`rota-rt-user-style.json`).

### Decisões Técnicas Importantes
1. **`host.jsx` estritamente ES3:** o engine ExtendScript do Premiere não suporta ES6+. Qualquer edição em `extensions/cep-bridge/host.jsx` deve passar pelo lint ES3.
2. **Sem PyAV no `faster-whisper`:** `transcribe.py` decodifica áudio via FFmpeg para WAV 16kHz mono → NumPy `float32` para evitar incompatibilidade com PyAV 19 no Python 3.13.
3. **Aliases multilíngues (PT-BR / EN-US / ES):** `host.jsx` mapeia `Motion`/`Movimento`, `Scale`/`Escala`, `Position`/`Posição`, `Lumetri Color`/`Cor de Lumetri`, `Crop`/`Cortar`, `Constant Power`/`Potência constante`, etc.
4. **Proteção de trilhas e áudio:** `batch_keep_ranges` pula trilhas travadas (`isLocked()`), e inserções em `V2+` (B-Roll / Split-Screen) travam temporariamente as trilhas de áudio antes de `overwriteClip` e restauram os cadeados em `finally`.
5. **Economia de tokens (`Hydrogen Low Ready`):** payloads compactos (`includeComponents: false`), passagem de `transcriptPath`/`preprocessPath` por disco em vez de arrays no chat, `contactSheet: true` em frames, e `AGENTS.md` enxuto com conhecimento profundo carregado sob demanda nas Skills.
6. **Perfis locais salvos no repo:** os arquivos que estavam em `%LOCALAPPDATA%\PremiereProStudioMCP\` (`anuncios-rota-rt.json` e `rota-rt-user-style.json`) foram copiados para `config/brand-kits/` e `config/style-profiles/` para que já funcionem automaticamente no novo PC.

### Próximos Passos / Melhorias Futuras (Opcional)
- Inicializar commits no Git (`git add . ; git commit -m "v3.1.0"`) se quiser sincronizar entre máquinas via repositório remoto.
- Expandir a cobertura nativa da ponte **UXP** (`extensions/uxp-bridge/main.js`) conforme a Adobe liberar mais APIs de escrita de efeitos/razor/transições no UXP (hoje o CEP assume com 100% de paridade como fallback transparente).
- Configurar `PREMIERE_STUDIO_BROLL_DIR`, `PREMIERE_STUDIO_SFX_DIR` e/ou `PEXELS_API_KEY`/`PIXABAY_API_KEY` no novo PC para AutoB-Roll e AutoSFX com seu acervo.

---

## 3. Pré-Requisitos e Como Subir no Novo PC (Windows)

### Pré-Requisitos
- **Windows 10/11** com PowerShell 5.1+
- **Adobe Premiere Pro 2025/2027 (v25.1+ / v27.0+)**
- **Node.js `>= 20.0.0`** (testado com `v24.22.1`)
- **Python `>= 3.11`** (testado com `3.13.14`)
- **FFmpeg + FFprobe no `PATH`** (`winget install Gyan.FFmpeg`) — testado com FFmpeg `9.0.2`
- *(Opcional)* **GPU NVIDIA com driver CUDA 12** para Whisper acelerado em `float16` (notebooks sem GPU fazem fallback automático para CPU `int8`).

### Instalação em 1 Comando no Novo PC
Abra o PowerShell na raiz da pasta copiada e execute:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-machine.ps1
```
*(Se preferir ambiente Python isolado em `.venv`, rode com `-CreateVenv`.)*

Esse script automaticamente:
1. Executa `npm install` e `npm run build`
2. Instala as dependências Python (`packages/media-worker/requirements.txt`)
3. Verifica/garante o modelo `face_detection_yunet_2023mar.onnx`
4. Instala as pontes CEP e UXP no Premiere Pro (`%APPDATA%\Adobe\CEP\extensions\` e `%APPDATA%\Adobe\UXP\Plugins\External\`)
5. Instala o plugin no Antigravity (`%USERPROFILE%\.gemini\config\plugins\premiere-pro-studio\`) gerando o `mcp_config.json` portátil com os caminhos reais do novo PC
6. Executa `scripts/verify-env.ps1` validando todo o ambiente.

> **Dica de CEP no Windows (primeira vez no novo PC):** se o painel `Janela > Extensões > Premiere Pro Studio` não aparecer no Premiere por causa de extensão não assinada, habilite `PlayerDebugMode = 1` em `HKCU\Software\Adobe\CSXS.12` (e `CSXS.11`) no Registro do Windows e reinicie o Premiere.

### Comandos para Rodar Testes e Verificação no Novo PC
```powershell
# Build TypeScript
npm run build

# Testes TypeScript (Vitest — 19 testes, inclui paridade 52/52)
npm test

# Testes Python (unittest — 11 testes)
python -m unittest discover -s packages/media-worker/tests -v

# Verificar integridade completa do ambiente
powershell -ExecutionPolicy Bypass -File scripts/verify-env.ps1
```

---

## 4. Plugins, MCPs e Configurações Globais do Antigravity (Fora da Pasta do Projeto)

Este projeto **não depende de nenhum MCP externo de terceiros**. Ele próprio instala tudo que precisa fora da pasta do projeto quando você roda `scripts/setup-machine.ps1` (ou os scripts individuais abaixo):

| Item Global (fora do projeto) | Caminho no Novo PC | Como restaurar |
| :--- | :--- | :--- |
| **Plugin Antigravity `premiere-pro-studio`** (inclui `mcp_config.json`, `rules/AGENTS.md` e 9 Skills) | `%USERPROFILE%\.gemini\config\plugins\premiere-pro-studio\` | Automático via `scripts/install-antigravity-plugin.ps1` |
| **Extensão CEP do Premiere Pro** | `%APPDATA%\Adobe\CEP\extensions\com.antigravity.premiere.studio.cep\` | Automático via `scripts/install-premiere-bridges.ps1` |
| **Plugin UXP do Premiere Pro** | `%APPDATA%\Adobe\UXP\Plugins\External\com.antigravity.premiere.studio.uxp\` | Automático via `scripts/install-premiere-bridges.ps1` |
| **Cache, tokens e checkpoints de sessão** | `%LOCALAPPDATA%\PremiereProStudioMCP\` | Recriado automaticamente na 1ª execução (`bridge-token`, `bridge-session.json`, cache Whisper/B-Roll/SFX) |
| **Variáveis de ambiente opcionais** (`PEXELS_API_KEY`, `PIXABAY_API_KEY`, `PREMIERE_STUDIO_BROLL_DIR`, `PREMIERE_STUDIO_SFX_DIR`) | Variáveis de ambiente do Windows ou `.env` | Consultar `.env.example` na raiz do projeto |
| *(Opcional — usado nas suas edições ROTA/RT)* **Plugin FilmImpact no Premiere** | Instalador próprio da FilmImpact | Necessário apenas se for aplicar a regra do efeito `Aumentar` (`AE.Impact_Grow_FX`) e `Câmera de movimento` |

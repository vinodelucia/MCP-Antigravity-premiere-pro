# Premiere Pro Studio MCP

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![CUDA](https://img.shields.io/badge/NVIDIA-CUDA%2012-76B900?logo=nvidia&logoColor=white)
![Adobe Premiere Pro](https://img.shields.io/badge/Adobe%20Premiere%20Pro-2027%2B%20(UXP%20%2B%20CEP)-9999FF?logo=adobepremierepro&logoColor=white)
![MCP](https://img.shields.io/badge/Protocol-Model%20Context%20Protocol-000000)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

**Premiere Pro Studio MCP** é um servidor **Model Context Protocol (MCP)** de nível de produção para automação inteligente e edição audiovisual assistida por IA no **Adobe Premiere Pro**, combinando:

- **52 Tools MCP** em TypeScript (`packages/mcp-server`)
- **Bridge Híbrida UXP + CEP** (`extensions/uxp-bridge`, `extensions/cep-bridge`) com suporte multilíngue (`matchName`) e painel **Apple Glass** dentro do Premiere Pro
- **Media Worker Local em Python + CUDA/FFmpeg** (`packages/media-worker`) para transcrição, detecção de silêncios, Smart Reframe, legendas animadas e QC técnico
- **Plugin Antigravity v3.1** (`antigravity-plugin`) com skills especializadas, regras operacionais e governança de custo/hardware

---

## Arquitetura

```mermaid
flowchart LR
    A[Agente IA / Antigravity] <-->|JSON-RPC stdio| B[MCP Server<br/>TypeScript - 52 Tools]
    B <-->|WebSocket / HTTP| C[Bridge Hub]
    C <-->|UXP / CEP| D[Adobe Premiere Pro<br/>Painel Apple Glass + ExtendScript ES3]
    B <-->|Subprocesso JSON| E[Media Worker<br/>Python + Faster-Whisper + OpenCV YuNet + FFmpeg]
```

---

## Principais Recursos

- **Suite Completa de Edição por IA (52 Tools):**
  - `ai_cut_by_phrase` (corte 1-shot por frase), `ai_detect_silences`, `ai_remove_fillers` (com micro-crossfades) e `ai_detect_bad_takes`
  - `ai_smart_reframe` (`9:16`, `1:1`, `4:5` sem barras pretas, com detecção facial YuNet)
  - `ai_generate_animated_captions` (5 estilos alpha `.mov`: Hormozi Pop, Karaoke, Box Bounce, Editorial, Cinema)
  - `ai_build_viral_package` (cortes virais estilo OpusClip) e `ai_assemble_stringout` (montagem narrativa)
  - `timeline_generate_fcpxml`, `audio_sync_multicam`, `audio_voice_polish`, `color_lumetri_manage`, `brand_kit_manage` e `ai_technical_qc`
- **Auto-Profiler de Hardware (`system_hardware_profile`):** detecta GPU/VRAM/encoders (`h264_nvenc`, `hevc_nvenc`, etc.) e adapta Whisper e Smart Reframe automaticamente para desktops ou notebooks.
- **Governança de Custo & Modelo (`estimate_job_cost`):** estima complexidade e solicita autorização antes de tarefas pesadas.
- **Proteção de Timeline (`Backups`):** snapshots automáticos (`Nome__BACKUP_YYYYMMDD_HHMMSS`) no bin `Backups`, mantendo a sequência original intacta.
- **Painel Apple Glass no Premiere Pro:** catálogo pesquisável dos 52 comandos, fluxos prontos, favoritos fixados e modo Dark/Light.

---

## Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **MCP Server & Bridge Hub** | TypeScript, Node.js, Zod, Vitest |
| **Media Worker (IA & Vídeo)** | Python 3.12, Faster-Whisper (CUDA), OpenCV (YuNet), FFmpeg, Pydantic |
| **Premiere Pro Integration** | Adobe UXP, Adobe CEP, ExtendScript (ES3), HTML/CSS (Apple Glass UI) |
| **Automação & Qualidade** | PowerShell setup scripts, Spec-Driven Development (`_sdd/`), ES3 Lint |

---

## Setup Rápido (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-machine.ps1
```

O script verifica Node.js/FFmpeg, instala dependências npm e Python/CUDA, compila os pacotes TypeScript, sincroniza o catálogo de comandos e instala as bridges do Premiere Pro e o plugin do Antigravity.

---

## Comandos de Desenvolvimento & Testes

```powershell
# Build dos pacotes TypeScript
npm run build

# Testes unitários (TypeScript / Vitest)
npm test

# Testes do Media Worker (Python)
python -m unittest discover -s packages/media-worker/tests -v

# Reinstalar bridges e verificar ambiente
powershell -ExecutionPolicy Bypass -File scripts/install-premiere-bridges.ps1
powershell -ExecutionPolicy Bypass -File scripts/install-antigravity-plugin.ps1
powershell -ExecutionPolicy Bypass -File scripts/verify-env.ps1
```

---

## Estrutura do Projeto

```text
├── antigravity-plugin/   # Plugin, regras e skills para o Antigravity
├── config/               # Catálogo mestre de comandos (52 tools)
├── extensions/           # Bridges CEP (ES3) e UXP para Adobe Premiere Pro
├── packages/
│   ├── bridge-hub/       # Hub de comunicação WebSocket/HTTP
│   ├── contracts/        # Schemas e contratos compartilhados
│   ├── mcp-server/       # Servidor MCP (52 tools)
│   └── media-worker/     # Worker Python (Whisper, YuNet, FFmpeg, QC)
├── scripts/              # Scripts de setup, sync e verificação de ambiente
└── _sdd/                 # Documentação Spec-Driven Development
```

---

## Licença

Distribuído sob a licença **MIT**. Consulte [LICENSE](LICENSE) para mais informações.

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:1a1b27,50:6366f1,100:a855f7&height=200&section=header&text=Premiere%20Pro%20Studio%20MCP&fontSize=42&fontColor=ffffff&fontAlignY=38&desc=v4.2%20%C2%B7%20AI-Powered%20Video%20Editing%20Automation%20for%20Adobe%20Premiere%20Pro&descAlignY=58&descSize=16" width="100%" />

<a href="https://github.com/vinodelucia/MCP-Antigravity-premiere-pro">
  <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=20&duration=3000&pause=1000&color=A855F7&center=true&vCenter=true&width=700&lines=26+Cohesive+MCP+Super-Tools+(100%25+of+52+Capabilities);Hybrid+UXP+%2B+Modular+ES3+CEP+Bridge+%2B+Apple+Glass+UI;Local+CUDA+%2B+Faster-Whisper+%2B+OpenCV+YuNet+%2B+FFmpeg;Production-Hardened+Spec-Driven+Audiovisual+Pipeline" alt="Typing SVG" />
</a>

<br/>

[![CI](https://github.com/vinodelucia/MCP-Antigravity-premiere-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/vinodelucia/MCP-Antigravity-premiere-pro/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/Version-4.2.0-8B5CF6?style=for-the-badge)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)
![NVIDIA CUDA](https://img.shields.io/badge/CUDA-12.x-76B900?style=for-the-badge&logo=nvidia&logoColor=white)
![Adobe Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-2025%2F2027-9999FF?style=for-the-badge&logo=adobepremierepro&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)

</div>

---

## Overview

**Premiere Pro Studio MCP v4.2** is a production-hardened **Model Context Protocol (MCP)** server and hybrid **UXP + CEP** bridge that brings autonomous, AI-driven video editing workflows directly into **Adobe Premiere Pro**.

Built with a clean modular architecture (`src/`, `tests/`, `infra/`, `docs/`), it consolidates **52 audiovisual editing capabilities into 26 cohesive super-tools** (~45% fewer schema tokens per turn), powered by a **local CUDA/FFmpeg Python Media Worker**, **8 modular ES3 ExtendScript modules**, and an **Apple Glass v4** in-app panel.

---

## Architecture

```mermaid
flowchart LR
    A[AI Agent / Antigravity] <-->|MCP Stdio · 26 Super-Tools| B[src/backend/mcp<br/>TypeScript Core]
    B --> DB[src/database<br/>Brand Kits · Style Profiles · Macros]
    B --> AUTH[src/auth<br/>Session & Token Auth]
    B <-->|WebSocket 127.0.0.1:37219| HUB[src/backend/bridge<br/>Capability Router & SafetyGuard]
    HUB -->|Primary Read| UXP[src/services/premiere-uxp<br/>UXP Manifest v5]
    HUB -->|Full R/W Fallback| CEP[src/services/premiere-cep<br/>8 Modular ES3 JSX → host.jsx]
    UI[src/frontend/panel<br/>Apple Glass UI v4] --> UXP
    UI --> CEP
    B <-->|JSON-RPC Stdio| PY[src/services/media-worker<br/>Whisper · YuNet · FFmpeg · QC]
    PY --> API[src/apis<br/>Pexels / Pixabay Clients]
```

---

## Key Features

- **26 Cohesive MCP Super-Tools (Zero Capability Loss):**
  - **AI Rough Cut (`ai_rough_cut`, `ai_transcribe`, `ai_stringout`):** 1-shot phrase cutting, RMS-audited silence removal, filler removal with micro-crossfades, and **AutoRepeat PRO** bad-take detection.
  - **AI Smart Reframe (`ai_smart_reframe`):** `16:9` → `9:16` / `1:1` / `4:5` (plus 2-person Split-Screen) with zero black bars using **OpenCV YuNet** face tracking.
  - **True-Alpha Animated Captions (`ai_captions`):** 5 styles (*Hormozi Pop, Karaoke, Box Bounce, Editorial, Cinema*) rendered as validated `qtrle argb` alpha `.mov` overlays.
  - **B-Roll, Viral & Delivery (`ai_broll`, `ai_viral`, `ai_qc_and_publish`, `ai_profile_and_style`):** local/stock B-Roll + AutoSFX, OpusClip-style viral discovery, Style DNA & Diff Learning, Brand Kits, and pre-delivery Technical QC.
  - **Full Timeline, Effects, Color & Audio (`timeline_edit`, `clip_effects`, `clip_motion`, `color_lumetri`, `audio_mix`):** multilingual `matchName` resolution (EN/PT/ES), MOGRT JSON Capsule updates, AutoZoom, Lumetri auto-match, and multicam FFT audio sync.
- **Hardware Auto-Profiler & Cost Governance (`premiere_session`):** detects GPU/VRAM/NVENC and adapts Whisper/Reframe automatically for workstations or CPU-only laptops.
- **Non-Destructive Timeline Protection (`premiere_backup`):** automatic `Backups` bin snapshots before mutations + locked-track protection + *never-blind-retry*.
- **Apple Glass v4 In-App Panel:** searchable catalog of all 26 super-tools, 10 guided workflows, live progress telemetry, and 1-click Backups drawer.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **MCP Server & Bridge Hub** | TypeScript 5, Node.js >= 20, Zod, WebSocket (`ws`), Vitest |
| **AI & Media Worker** | Python >= 3.11, Faster-Whisper (CUDA), OpenCV (YuNet), FFmpeg, Pydantic |
| **Premiere Pro Integration** | Adobe UXP v5, Adobe CEP (CSXS 12), Modular ExtendScript ES3, Apple Glass CSS/JS |
| **DevOps & Quality** | GitHub Actions CI, automated ES3 Lint, PowerShell 1-command setup, Spec-Driven Docs |

---

## Quick Start (Windows)

```powershell
# 1. Install dependencies, compile ES3/TS, install Premiere bridges, AME preset & Antigravity plugin
powershell -ExecutionPolicy Bypass -File infra/scripts/setup-machine.ps1

# 2. Run full automated test suite (TypeScript + Python)
$env:PREMIERE_BRIDGE_NO_SESSION_FILE="1"; npm.cmd test
$env:PYTHONPATH="src\services\media-worker\src;src"; python -m unittest discover -s tests\py -v

# 3. Open Adobe Premiere Pro -> Window -> Extensions -> "Premiere Studio MCP"
```

<details>
<summary><b>Development Commands & Project Structure</b></summary>

```powershell
# Build ES3 host.jsx (with ES3 lint), sync Apple Glass panel assets, and compile TypeScript
npm.cmd run build

# Reinstall Premiere bridges & Antigravity plugin and verify environment
powershell -ExecutionPolicy Bypass -File infra/scripts/install-bridges.ps1
powershell -ExecutionPolicy Bypass -File infra/scripts/install-plugin.ps1
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-env.ps1
```

```text
├── .github/workflows/ci.yml # Automated CI (ES3 lint, tsc, Vitest, Python unittest)
├── .pipeline/               # Orchestration state, plan, tracker & FinOps budget
├── antigravity-plugin/      # Installable Antigravity plugin v4.2 (rules + 10 skills)
├── docs/                    # Executable specs (00-soul .. 05-lessons-learned)
├── infra/                   # AME CBR 50 Mbps preset & Windows setup/verify scripts
├── src/
│   ├── apis/                # Isolated external stock media clients (Pexels/Pixabay)
│   ├── auth/                # Persistent bridge token & session discovery
│   ├── backend/             # Contracts (Zod), BridgeHub (WS) & 26 MCP Super-Tools
│   ├── database/            # BrandKit, StyleProfile & Macro stores + white-label seeds
│   ├── frontend/panel/      # Single source of truth for Apple Glass UI v4
│   └── services/            # Python Media Worker, Modular CEP ES3 & UXP v5 bridges
└── tests/                   # TypeScript (Vitest) & Python (unittest) test suites
```

</details>

---

## License

Distributed under the **MIT** License. See [LICENSE](LICENSE) for more information.

<div align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:1a1b27,50:6366f1,100:a855f7&height=100&section=footer" width="100%" />
</div>

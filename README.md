<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:1a1b27,50:6366f1,100:a855f7&height=200&section=header&text=Premiere%20Pro%20Studio%20MCP&fontSize=42&fontColor=ffffff&fontAlignY=38&desc=AI-Powered%20Video%20Editing%20Automation%20for%20Adobe%20Premiere%20Pro&descAlignY=58&descSize=16" width="100%" />

<a href="https://github.com/vinodelucia/MCP-Antigravity-premiere-pro">
  <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=20&duration=3000&pause=1000&color=A855F7&center=true&vCenter=true&width=680&lines=52+MCP+Tools+for+Adobe+Premiere+Pro;Hybrid+UXP+%2B+CEP+Bridge+%2B+Apple+Glass+UI;Local+CUDA+%2B+Faster-Whisper+%2B+OpenCV+YuNet;Spec-Driven+AI+Audiovisual+Pipeline" alt="Typing SVG" />
</a>

<br/>

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)
![NVIDIA CUDA](https://img.shields.io/badge/CUDA-12.x-76B900?style=for-the-badge&logo=nvidia&logoColor=white)
![Adobe Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-2027%2B-9999FF?style=for-the-badge&logo=adobepremierepro&logoColor=white)
![MCP](https://img.shields.io/badge/Protocol-MCP-000000?style=for-the-badge)
![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)

</div>

---

## Overview

**Premiere Pro Studio MCP** is a production-grade **Model Context Protocol (MCP)** server and hybrid **UXP + CEP** bridge that brings autonomous, AI-driven video editing workflows directly into **Adobe Premiere Pro**.

It combines a **52-tool TypeScript MCP server**, a **local CUDA/FFmpeg Python Media Worker** (Faster-Whisper, OpenCV YuNet, loudness & QC analysis), and an **Apple Glass** in-app panel for Premiere Pro—governed by cost/hardware profiling and automatic timeline backups.

---

## Architecture

```mermaid
flowchart LR
    A[AI Agent / Antigravity] <-->|JSON-RPC stdio| B[MCP Server<br/>TypeScript · 52 Tools]
    B <-->|WebSocket / HTTP| C[Bridge Hub]
    C <-->|UXP / CEP| D[Adobe Premiere Pro<br/>Apple Glass UI + ExtendScript ES3]
    B <-->|JSON Subprocess| E[Media Worker<br/>Python · Whisper · YuNet · FFmpeg]
```

---

## Key Features

- **52-Tool AI Editing Suite**
  - **Smart Rough Cut:** `ai_cut_by_phrase` (1-shot), `ai_detect_silences`, `ai_remove_fillers` (with micro-crossfades), and `ai_detect_bad_takes`.
  - **AI Smart Reframe:** `ai_smart_reframe` (`9:16`, `1:1`, `4:5`) with zero black bars using **OpenCV YuNet** face tracking.
  - **Animated Captions:** `ai_generate_animated_captions` with 5 alpha-channel `.mov` styles (*Hormozi Pop, Karaoke, Box Bounce, Editorial, Cinema*).
  - **Viral & Narrative Workflows:** `ai_build_viral_package` (OpusClip-style shorts) and `ai_assemble_stringout` (narrative assembly).
  - **Color, Audio & Delivery:** `color_lumetri_manage`, `audio_sync_multicam`, `audio_voice_polish`, `timeline_generate_fcpxml`, `brand_kit_manage`, and `ai_technical_qc`.
- **Hardware Auto-Profiler (`system_hardware_profile`):** Automatically detects GPU/VRAM/encoders (`h264_nvenc`, `hevc_nvenc`, etc.) and tunes Whisper and Reframe settings for desktops or laptops.
- **Cost & Model Governance (`estimate_job_cost`):** Estimates complexity and requests user approval before heavy operations.
- **Non-Destructive Timeline Protection:** Automatic snapshots (`Name__BACKUP_YYYYMMDD_HHMMSS`) saved in the `Backups` bin before mutations.
- **Apple Glass In-App Panel:** Searchable catalog of all 52 commands, 6 quick workflows, pinned favorites, and Dark/Light mode inside Premiere Pro.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **MCP Server & Bridge Hub** | TypeScript, Node.js, Zod, Vitest |
| **AI & Media Worker** | Python 3.12, Faster-Whisper (CUDA), OpenCV (YuNet), FFmpeg, Pydantic |
| **Premiere Pro Integration** | Adobe UXP, Adobe CEP, ExtendScript (ES3), HTML/CSS (Apple Glass UI) |
| **Automation & Specs** | PowerShell setup scripts, Spec-Driven Development (`_sdd/`), ES3 Lint |

---

## Quick Start (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-machine.ps1
```

The setup script checks Node.js & FFmpeg, installs npm and Python/CUDA dependencies, builds all TypeScript packages, syncs the 52-command catalog, and installs both the Premiere Pro bridges and the Antigravity plugin.

<details>
<summary><b>Development & Testing Commands</b></summary>

```powershell
# Build TypeScript packages
npm run build

# Run TypeScript unit tests (Vitest)
npm test

# Run Python Media Worker tests
python -m unittest discover -s packages/media-worker/tests -v

# Reinstall bridges and verify environment
powershell -ExecutionPolicy Bypass -File scripts/install-premiere-bridges.ps1
powershell -ExecutionPolicy Bypass -File scripts/install-antigravity-plugin.ps1
powershell -ExecutionPolicy Bypass -File scripts/verify-env.ps1
```

</details>

---

## Project Structure

```text
├── antigravity-plugin/   # Antigravity plugin, operational rules, and skills
├── config/               # Master 52-tool command catalog & brand kits
├── extensions/           # Hybrid CEP (ES3) and UXP bridges for Premiere Pro
├── packages/
│   ├── bridge-hub/       # WebSocket/HTTP communication hub
│   ├── contracts/        # Shared schemas and contracts
│   ├── mcp-server/       # MCP server (52 tools)
│   └── media-worker/     # Python worker (Whisper, YuNet, FFmpeg, QC)
├── scripts/              # Setup, catalog sync, and environment verification
└── _sdd/                 # Spec-Driven Development documentation
```

---

## License

Distributed under the **MIT** License. See [LICENSE](LICENSE) for more information.

<div align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:1a1b27,50:6366f1,100:a855f7&height=100&section=footer" width="100%" />
</div>

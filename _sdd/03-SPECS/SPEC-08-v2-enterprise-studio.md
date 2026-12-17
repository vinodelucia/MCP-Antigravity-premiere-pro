# SPEC-08 — v2 Enterprise Studio: Portability, Cost Governance, Backups Bin & Pro Market Workflows

## 1. Multi-Machine Windows Portability
- **Hardware Auto-Profiler (`system_hardware_profile`):** Detects OS, CPU cores, RAM, NVIDIA GPU/VRAM (`nvidia-smi`), FFmpeg hardware encoders (`h264_nvenc`, `h264_amf`, `h264_qsv`, `libx264`), and `ctranslate2` availability -> classifies machine as `workstation | mid-gpu | cpu-laptop` and recommends Whisper model/device, Smart Reframe FPS, and video encoder.
- **Portable Installer (`scripts/setup-machine.ps1` + `packages/media-worker/requirements.txt`):** Eliminates hardcoded paths; `install-antigravity-plugin.ps1` generates `mcp_config.json` dynamically with the machine's resolved repository path and Python executable.
- **Language-Agnostic Premiere Host (`host.jsx`):** Resolves components and properties via Adobe `matchName` + EN-US / PT-BR / ES display aliases (`Motion`/`Movimento`/`AE.ADBE Motion`, `Scale`/`Escala`, `Position`/`Posição`, `Lumetri Color`/`Cor de Lumetri`, `Volume`/`Level`/`Nível`).

## 2. Automatic `"Backups"` Bin Organization
- Every snapshot (`sequence.createOrClone` with `isBackup: true` or `targetBin: "Backups"`) creates/reuses root bin `Backups`, names the clone `<SeqName>__BACKUP_YYYYMMDD_HHMMSS`, moves the sequence `ProjectItem` into `Backups`, and keeps the user's original sequence active when `activate: false`.

## 3. Cost & Model Escalation Governance
- `estimate_job_cost`: Evaluates task complexity, media duration, clip count, current LLM tier (`Hydrogen Low`), and detected hardware tier -> returns `{ tier, recommendedModel, requiresUserApproval, estimatedLocalSeconds, hardwareTier, reason, economicAlternative }`.
- Mandatory rule in `AGENTS.md`: Alert the user and request explicit approval before running heavy jobs or escalating to a more complex model.

## 4. Auto-Briefing Pre-Processor (`ai_preprocess_video`)
- Runs once per video/sequence (`probe_media`, `analyze_loudness`, `detect_silences`, sequence alignment check, and fast 3-point Whisper topic sample or cached transcript summary), saving `preprocessPath` so downstream cuts/mixes reuse cached ranges immediately.

## 5. Pro-Market Workflows
- **AutoFiller + Micro-Crossfades (`ai_remove_fillers`, `audio.applyMicroCrossfades`):** Detects PT-BR & EN speech fillers (`éé`, `hã`, `ah`, `uh`, `um`, `erm`, `tipo`, `né`) and cuts with short `Constant Power` audio crossfades to eliminate clicks.
- **OpusClip Viral Package (`ai_build_viral_package`):** Two-phase workflow (`discover` -> user selection -> `assemble` 9:16 Smart Reframe + Animated Captions + AutoZoom + `-14 LUFS` check).
- **Eddie AI / Descript Stringout (`ai_assemble_stringout`):** Topic-driven transcript selection and narrative assembly (`dryRun: true` by default).
- **Git-Ready Brand Kits (`brand_kit_manage`, `config/brand-kits/`):** Portable JSON profiles per client/channel (aspect ratio, caption style, target LUFS, bin structure, Lumetri defaults).
- **Pre-Delivery Technical QC (`ai_technical_qc`):** Premiere `sequence.technicalAudit` (gaps, flash frames, disabled clips, muted tracks, resolution mismatch) + FFmpeg `blackdetect` + EBU R128 loudness/True Peak check.
- **Mass-Cut XML (`timeline_generate_fcpxml`):** Generates Premiere-native `xmeml v4` XML and optionally imports into bin `AI_Sequences`.
- **Multi-Cam AutoSync & Voice Polish (`audio_sync_multicam`, `audio_voice_polish`):** FFT amplitude-envelope cross-correlation sync + native Premiere voice chain + LUFS normalization.

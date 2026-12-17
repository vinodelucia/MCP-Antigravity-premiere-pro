# PRD — Premiere Pro Studio MCP & Antigravity Plugin

## 1. Vision & Purpose
Build a clean, Spec-Driven Development (SDD) Model Context Protocol (MCP) studio giving Antigravity deterministic, safe, and comprehensive control over **Adobe Premiere Pro 2027+** (and resilient across Adobe's multiple yearly updates), augmented by a local CUDA/FFmpeg AI Media Worker and multimodal frame inspection.

## 2. Target User & Workflows
Video editor operating Adobe Premiere Pro 2027 on Windows (RTX 3060 12GB, FFmpeg 9.x, Python 3.13, Node 24) who wants Antigravity to execute day-to-day editorial, finishing, and social repurposing workflows:
- **Decupagem & Rough Cuts:** Silence removal (`AutoSilence`), bad-take/repeat detection (`AutoRepeat`), transcript-driven cuts, beat-sync cuts, markers.
- **Effects, Keyframes & Motion:** Applying/removing effects, inspecting/animating parameters with easing (`linear`, `bezier`, `hold`, `ease_in`, `ease_out`, `ease_in_out`), punch-in `AutoZoom`, transitions, MOGRTs.
- **Color & Audio:** Lumetri Color grading & LUTs, EBU R128 loudness analysis & normalization, audio ducking/mixing, `AutoPodcast` multi-cam speaker switching.
- **Intelligent Multi-Format Repurposing:** `AutoResize / Smart Reframe` converting `16:9` -> `9:16`, `1:1`, `4:5` with full-frame fill (zero black bars) and smoothed face-tracking keyframes that snap cleanly across scene cuts.
- **Animated Captions & Viral Discovery:** Word-level Whisper transcription rendered into varied animated caption styles (`hormozi_pop`, `karaoke_highlight`, `box_bounce`, `minimal_editorial`, `cinema_fade`) with transparent `.mov` overlay + `.srt`/`.ass`, `AutoViral` hook scoring, and `AutoB-Roll` slot suggestions.
- **Visual QC & Batch Delivery:** Multimodal frame capture (`ai_inspect_frames` with optional safe-zone guides) + Media Encoder / direct export + reusable JSON macros.

## 3. Non-Functional Requirements
- **Update Resilience:** Dynamic capability negotiation on WebSocket handshake (`uxp` primary + `cep` fallback) so Adobe updates never silently break workflows.
- **Editorial Safety:** Auto-snapshot (`sequence.clone`) before batch/destructive edits, `dryRun` support, strict never-blind-retry rule on ambiguous mutations, explicit `VerificationStatus`.
- **Token Economy:** Orthogonal, batch-capable tools (~36 tools) + Antigravity `rules/AGENTS.md` + 6 progressive-disclosure `SKILL.md` playbooks.
- **Protocol Purity:** Zero non-protocol output on `stdout` for both the Node MCP server and Python Media Worker (`stderr` only for logs).

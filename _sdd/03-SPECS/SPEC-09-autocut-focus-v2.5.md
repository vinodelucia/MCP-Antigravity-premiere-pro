# SPEC-09 — AutoCut Focus v2.5 (AutoZoom Batch + AutoB-Roll Local/Stock + Split-Screen Reframe + Common Recipes)

## 1. Objective
Close the top high-frequency gaps vs. AutoCut (`AutoZoom`, `AutoB-Roll`, `AutoResize Split-Screen`) **without expanding the 50-tool MCP surface** (maintaining 1:1 catalog parity and Hydrogen Low token discipline), add locked-track safety in `batch_keep_ranges`, and codify common daily playbooks into the Antigravity Plugin (`common-recipes`).

## 2. Upgraded Components

### 2.1 `clip_auto_zoom` + `effects.batchAutoZoom`
- **Single mode (`mode: "single"`):** Preserves existing 4-keyframe eased punch-in/out on one clip.
- **Sequence rhythmic mode (`mode: "sequence_rhythmic"`):**
  - Patterns: `punch_in_out`, `alternating_cuts`, `slow_push`.
  - Preserves each clip's current Motion Scale (`preserveClipScale: true`) so vertical/cropped sequences zoom proportionally without revealing black edges.
  - Optional `transcriptPath` aligns zoom triggers cleanly to speech segment starts spaced by `intervalSec`.

### 2.2 `ai_suggest_broll_slots` + `media.plan_and_fetch_broll` + `timeline.insertBrollBatch`
- **Planning & keyword extraction:** Unicode NFKD stopword removal (PT-BR & EN) yields concise visual queries (`searchQuery`) spaced across `[startSec, endSec]`.
- **Sourcing priority:**
  1. Local folders (`localLibraryDirs` and `;`-separated `PREMIERE_STUDIO_BROLL_DIR`), avoiding duplicate reuse when alternatives exist.
  2. Free stock APIs (`PEXELS_API_KEY`, `PIXABAY_API_KEY` or explicit args) cached under `<DATA_ROOT>/artifacts/broll_cache/`.
- **Premiere timeline placement:** Automatically locks audio tracks before `overwriteClip` on `V2` (preventing speaker audio overwrites), trims to slot duration, scales to fill frame, applies `Cross Dissolve` transitions when QE is ready, and restores original audio track locks.

### 2.3 `ai_smart_reframe` (`layout`) + `timeline.applyReframe`
- Adds `layout: "auto" | "single" | "split_screen"`.
- In `9:16` and `4:5`, `auto` activates `split_screen` when YuNet detects 2 horizontally separated confident faces in `>= 35%` of sampled frames.
- Computes half-panel full-fill scaling (`scalePercent` covering `width x height/2` with `zeroBlackBarsGuaranteed: true`), upper (`y=0.25`) and lower (`y=0.75`) panel tracking trajectories, and applies `V1` + `V2` (audio-locked) + optional `Crop` (`Bottom 50%` / `Top 50%`) across target clips.

### 2.4 Locked-Track Safety (`batch_keep_ranges`)
- Both video and audio track loops in `timeline.editClips -> batch_keep_ranges` skip locked tracks so background music/ambience tracks locked via `timeline_manage_tracks` remain uncut during `ai_detect_silences` or `ai_remove_fillers`.

### 2.5 Operational Playbooks ("Conhecimento Prévio")
- Added `antigravity-plugin/skills/common-recipes/SKILL.md` + updated `smart-reframe`, `project-and-motion`, and `rules/AGENTS.md` Rule #10.

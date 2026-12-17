# SPEC-11 — Style DNA & Feedback Learning Engine (v3.1)

## 1. Objective
Enable Premiere Pro Studio MCP to learn the user's real editing signature (Level 1: Style DNA extraction from finished sequences + Level 2: Structural diff learning from manual revisions after AI edits) with zero heavy event spies and minimal token usage, compiling insights into persisted `StyleProfile` JSONs and syncing into `Brand Kits`.

## 2. Components
1. **Contracts (`packages/contracts/src/tools.ts`):**
   - `StyleRuleSchema` and `StyleProfileSchema` modeling pacing, motion/AutoZoom, B-Roll coverage, A1/A2/A3 audio/SFX gains, Lumetri averages, confidence score (`0..1`), weighted `learnedRules[]`, and bounded `history[]`.
2. **ExtendScript Snapshot (`extensions/cep-bridge/host.jsx`):**
   - `sequence.styleSnapshot` captures active/named sequence tracks, clip source in/out points, Motion Scale/Position keyframes, Lumetri Color values, and Volume gain in dB (`pproPremiereLevelToDb`). Strictly ES3.
3. **Python Analysis & Learning (`packages/media-worker/src/media_worker/style_learning.py`):**
   - `extract_style_dna`: calculates ASL, hook pacing, opening hook pull detection, min silence cut threshold, optional Whisper-aligned cut padding & removed-filler ratio, zoom pattern & boost %, B-Roll stats, A1/A2/A3 audio/SFX stats, Lumetri averages, and inferred PT-BR rules.
   - `diff_style_snapshots`: aligns baseline AI snapshot vs manually revised timeline to detect trim deltas (`avgTrimDeltaStartMs` / `avgTrimDeltaEndMs`), zoom boost changes, B-Roll additions/removals, SFX/voice gain shifts, Lumetri adjustments, and `userNotes`.
   - `merge_style_profile`: applies EMA blending, confidence growth `1 - exp(-(samples + 1.5*diffs)/4)`, and rule weight reinforcement.
4. **Store & Unified MCP Tool (`ai_style_learn` — tool #52):**
   - `StyleProfileStore` persists profiles (`config/style-profiles/` + `%LOCALAPPDATA%\PremiereProStudioMCP\style-profiles\`) and checkpoints (`style-checkpoints/`).
   - Actions: `extract_dna`, `save_checkpoint`, `learn_from_diff`, `record_rule`, `get_profile`, `list_profiles`, `apply_to_brand_kit`.

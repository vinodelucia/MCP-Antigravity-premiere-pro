# SPEC-10 — Ultimate Studio v3.0 (Glossary, Custom Captions, AutoSFX, Color Match, Publish Package, Live Telemetry & Editorial Knowledge)

## 1. Objective
Deliver studio-grade finishing, client-specific personalization, live panel telemetry, quick backup rollback, and deep editorial/troubleshooting knowledge while expanding the MCP tool surface by only +1 tool (`ai_build_publish_package`, total **51 tools**).

## 2. Features Delivered
1. **Whisper Glossary + Client/Channel Profiles (`BrandKitSchema v3`):**
   - `glossary[]`, `captionConfig`, and `editingDefaults` stored in portable Git-ready Brand Kits (`config/brand-kits/` including new `vsl-ads-performance.json`).
   - `ai_transcribe_media`, `ai_cut_by_phrase`, and `ai_generate_animated_captions` merge kit/explicit glossary into Whisper `initial_prompt` (keyed into cache fingerprint).
2. **Customizable Animated Captions (`captions.py` + `ai_generate_animated_captions`):**
   - Supports `fontName`, `fontSize`, `#RRGGBB` `primaryColorHex`, `highlightColorHex`, `outlineColorHex`, and `marginV`, inheriting defaults from `brandKitId`.
3. **AutoSFX Engine (`sfx.py` + `timeline.insertSfxBatch`):**
   - Resolves SFX files from `sfxDirs` / `PREMIERE_STUDIO_SFX_DIR` or synthesizes clean broadcast-ready WAVs (`whoosh`, `pop`, `subtle_click`, `riser`, `beep`) via FFmpeg, inserting on track `A3` with all other tracks temporarily locked.
4. **Hook & Reorder Text-Based Editing (`viral.py` + `ai_assemble_stringout`):**
   - Supports `hookRange` (moved cleanly to timeline opening), `excludeRanges`, and custom `orderedRanges` compiled into Premiere `xmeml v4`.
5. **Publish Package (`publish.py` + `ai_build_publish_package`):**
   - Selects sharpest expressive frames (OpenCV Laplacian + YuNet face bonus) for Thumbnails + Contact Sheet, generates `00:00` YouTube chapters + Premiere timeline markers, suggests titles & hashtags, and saves `ENTREGA_<slug>.md`.
6. **Live Progress & Quick Backups Drawer (`BridgeHub.emitProgress` + `backups.list` / `backups.restore`):**
   - Apple Glass CEP/UXP panels display real-time progress bars for Whisper, AutoCaptions, AutoResize, AutoB-Roll, AutoZoom, and Publish Package, plus a zero-token `Backups` modal overlay for 1-click timeline recovery.
7. **Auto-Color Match (`vision.compute_color_match` + `color_lumetri_manage(action="auto_match")`):**
   - Compares CIE LAB & HSV stats between reference and target clips and computes/applies compensating Lumetri adjustments (`exposure`, `contrast`, `temperature`, `tint`, `saturation`).
8. **Deep Editorial & Troubleshooting Knowledge Base:**
   - Added `editorial-standards` and `premiere-troubleshooting` on-demand Skills + updated `common-recipes` and compact `AGENTS.md`.

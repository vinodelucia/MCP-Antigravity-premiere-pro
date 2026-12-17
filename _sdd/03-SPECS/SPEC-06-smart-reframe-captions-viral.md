# SPEC-06 — Smart Reframe (16:9 -> 9:16/1:1), Animated Captions, AutoViral & Multimodal Vision

## Scope
- `ai_smart_reframe`:
  - Analyzes source media with OpenCV YuNet (`cv2.FaceDetectorYN` with `face_detection_yunet_2023mar.onnx`) + pure-OpenCV motion/saliency centroid fallback (for B-roll or offline use) + scene-cut detection.
  - Computes **full-frame fill Scale** (`max(targetW/srcW, targetH/srcH) * 100`) so there are NEVER black bars.
  - Smooths subject tracking within scenes using deadzone + EMA smoothing, resets cleanly across scene cuts, clamps X/Y bounds so edges never expose black voids, and reduces keyframes with Douglas-Peucker simplification.
  - Optionally clones/creates target `9:16` (`1080x1920`), `1:1` (`1080x1080`), or `4:5` (`1080x1350`) sequence in Premiere and injects the Motion Scale + Position keyframes directly.
- `ai_generate_animated_captions`:
  - Converts Whisper word-level timestamps into `.ass` + `.srt` + transparent alpha `.mov` (`prores_ks yuva444p10le` / `qtrle argb`) in 5 presets: `hormozi_pop`, `karaoke_highlight`, `box_bounce`, `minimal_editorial`, `cinema_fade`, with optional `autoEmoji`.
  - Optionally imports the transparent overlay `.mov` straight onto the top Premiere video track.
- `ai_find_viral_clips`: Scores candidate windows (20s–75s) by hook signals, speech pace, audio energy, and scene density, returning ranked highlights ready for 9:16 repurposing.
- `ai_inspect_frames`: Extracts crisp frames at given timestamps (with optional 9:16 social safe-zone overlay) and returns MCP `image` content blocks for direct Antigravity visual QC.

## MCP Tools Covered
- `ai_smart_reframe`
- `ai_generate_animated_captions`
- `ai_find_viral_clips`
- `ai_inspect_frames`

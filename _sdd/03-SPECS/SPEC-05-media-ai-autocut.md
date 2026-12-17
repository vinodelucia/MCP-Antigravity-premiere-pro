# SPEC-05 — Media AI Analysis, Transcription, AutoSilence, AutoRepeat, Beats & Scenes

## Scope
- `ai_transcribe_media`: `faster-whisper` (`cuda/float16` auto-detected on RTX 3060 with `cpu/int8` fallback), VAD filtering, word-level timestamps, disk cache by SHA-256 + mtime + size, and `.srt` export.
- `ai_detect_silences`: FFmpeg `silencedetect` + configurable padding -> returns `silences[]` and `keepRanges[]`; optionally applies cuts directly to the active sequence (`applyToTimeline: true`, backed by `SafetyGuard`).
- `ai_detect_bad_takes`: `AutoRepeat` transcript similarity analyzer identifying false starts / repeated takes while preserving the cleanest final take.
- `media_beat_and_scene_detect`: Spectral flux/onset beat detector (`numpy`/`scipy`) + OpenCV histogram/diff scene cut detector, with optional marker placement on Premiere sequence.
- `ai_suggest_broll_slots`: Maps transcript topic shifts and pacing gaps into recommended B-Roll time windows and search queries.

## MCP Tools Covered
- `ai_transcribe_media`
- `ai_detect_silences`
- `ai_detect_bad_takes`
- `media_beat_and_scene_detect`
- `ai_suggest_broll_slots`

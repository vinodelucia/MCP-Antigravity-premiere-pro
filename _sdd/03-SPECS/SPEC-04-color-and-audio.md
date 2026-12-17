# SPEC-04 — Color Grading (Lumetri), Audio Mixing, Loudness & AutoPodcast

## Scope
- `color_lumetri_manage`: Read/write Lumetri Color parameters (Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Temperature, Tint, Saturation, Vibrance) and apply `.cube`/`.look` LUT paths.
- `audio_mix_manage`: Adjust clip volume in dB, apply keyframed audio ducking envelopes around voice ranges, toggle track mute/solo.
- `audio_analyze_loudness`: FFmpeg EBU R128 (`ebur128`) measurement returning Integrated LUFS, LRA, True Peak (dBTP), and exact gain delta to reach target LUFS (e.g., `-14` YouTube/Reels, `-16` Podcast, `-23` Broadcast).
- `timeline_auto_podcast`: Analyze N synced speaker audio tracks (`analyze_podcast_speakers`) with hysteresis and minimum shot duration (`minShotSec`), then enable/disable or cut multi-cam tracks in Premiere automatically.

## MCP Tools Covered
- `color_lumetri_manage`
- `audio_mix_manage`
- `audio_analyze_loudness`
- `timeline_auto_podcast`

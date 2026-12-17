# SPEC-03 — Effects, Keyframes, Motion, AutoZoom & MOGRTs

## Scope
- Enumerate installed video/audio effects and transitions on the host Premiere instance.
- Add, remove, enable/disable effects on timeline clips.
- Read and write component parameters and keyframes (`linear`, `bezier`, `hold`, `ease_in`, `ease_out`, `ease_in_out`).
- Apply video/audio transitions between adjacent clips or at clip heads/tails.
- `clip_auto_zoom`: Apply eased punch-in/punch-out Motion or Transform keyframes synced to cut points or speech emphasis timestamps.
- `mogrt_manage`: Import `.mogrt` templates onto sequence tracks, inspect exposed Essential Graphics properties, and update text/color/numeric values.

## MCP Tools Covered
- `effects_list_available`
- `clip_effects_manage`
- `clip_parameters_and_keyframes`
- `timeline_apply_transitions`
- `clip_auto_zoom`
- `mogrt_manage`

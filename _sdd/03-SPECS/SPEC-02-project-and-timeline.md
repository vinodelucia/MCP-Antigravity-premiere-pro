# SPEC-02 — Project Management, Timeline Editing & Export

## Scope
- Inspect project bins, items, proxies, labels, and metadata.
- Create bin structures, import media files, manage color labels, attach proxies, rename/move items, search items.
- Inspect active/named sequences (dimensions, fps, timebase, playhead, video/audio tracks, clips, components, markers).
- Create sequences (including 1080x1920 `9:16`, 1080x1080 `1:1`, 1080x1350 `4:5`, 1920x1080 `16:9`) or clone existing sequences.
- Edit timeline clips: `razor`, `ripple_delete`, `remove`, `trim`, `move`, `enable`, `disable`, `speed`, `batch_keep_ranges`, `insert`, `overwrite`.
- Manage sequence markers, track mute/solo/lock, playhead position, and export (Premiere direct or Adobe Media Encoder batch).

## MCP Tools Covered
- `project_inspect`, `project_organize_bins`, `project_import_media`, `project_manage_assets`, `project_find_items`, `project_export`
- `sequence_inspect`, `sequence_create_or_clone`, `timeline_edit_clips`, `timeline_insert_media`, `timeline_manage_markers`, `timeline_set_playhead`, `timeline_manage_tracks`

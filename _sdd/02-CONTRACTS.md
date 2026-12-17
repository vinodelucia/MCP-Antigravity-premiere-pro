# Contracts — Canonical Data & Protocol Specifications

## 1. Canonical Time Model
- All MCP tool inputs/outputs express time in **floating-point seconds** (`number >= 0`) unless explicitly tagged as `timecode` (`HH:MM:SS:FF`) or `ticks` (`string`).
- Premiere Pro internal ticks are converted deterministically using BigInt integer math where possible:
  - `TICKS_PER_SECOND = 254016000000n`
  - `secondsToTicksString(sec)`: converts seconds to exact tick string (`Math.round(sec * 1e6)` * `254016n`).
  - `ticksStringToSeconds(ticks)`: parses tick string via `BigInt` and converts to seconds.

## 2. Bridge JSON-RPC 2.0 & Handshake
### Handshake (`client -> hub`)
```json
{
  "type": "hello",
  "backend": "uxp | cep",
  "extensionVersion": "1.0.0",
  "premiereVersion": "27.0.0",
  "token": "<session-token>",
  "capabilities": ["project.read", "sequence.read", "..."]
}
```
### Request (`hub -> client`)
```json
{
  "jsonrpc": "2.0",
  "id": "req-uuid",
  "method": "sequence.inspect",
  "params": { ... }
}
```
### Response (`client -> hub`)
```json
{
  "jsonrpc": "2.0",
  "id": "req-uuid",
  "ok": true,
  "data": { ... },
  "error": { "code": "CAPABILITY_UNAVAILABLE | NOT_FOUND | EXECUTION_ERROR", "message": "..." }
}
```

## 3. Mutation Verification Envelope
Every mutating MCP tool returns:
```json
{
  "status": "verified | committed_unverified | not_applied | failed",
  "backend": "uxp | cep | dry-run",
  "snapshotName": "SeqName__AI_BACKUP_20261215_093000",
  "warnings": [],
  "verification": { "checked": true, "summary": "..." },
  "data": {}
}
```

## 4. Media Worker JSON-RPC (`stdio`, newline-delimited)
- Methods:
  - `system.health`
  - `media.probe`
  - `media.transcribe`
  - `media.detect_silences`
  - `media.analyze_loudness`
  - `media.detect_beats`
  - `media.detect_scenes`
  - `media.analyze_podcast_speakers`
  - `media.smart_reframe_track`
  - `media.generate_animated_captions`
  - `media.detect_bad_takes`
  - `media.score_viral_candidates`
  - `media.extract_frames`

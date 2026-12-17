# SPEC-01 — Bridge Hub, Handshake, SafetyGuard & Batch Execution

## Scope
- `packages/bridge-hub`: WebSocket server bound exclusively to `127.0.0.1` (default port `37219`, auto-fallback if occupied), writing `%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json` with `{ port, token, pid, updatedAt }`.
- Dynamic capability negotiation during `hello` handshake (`uxp` and `cep` sessions).
- `SafetyGuard` in `packages/mcp-server`:
  - Automatic sequence snapshot (`sequence.clone`) named `<seqName>__AI_BACKUP_<YYYYMMDD_HHMMSS>` before batch/destructive edits (`autoBackup !== false`).
  - Standardized `dryRun: true` plan output without mutating Premiere.
  - Strict no-blind-retry policy for mutating commands across backends.

## MCP Tools Covered
- `premiere_status`
- `premiere_list_capabilities`
- `premiere_snapshot_sequence`
- `premiere_execute_batch`

# Architecture — Premiere Pro Studio MCP

## 1. Hexagonal / Ports & Adapters Layout

```text
+-------------------------------------------------------------------+
| Antigravity Plugin (antigravity-plugin/)                          |
|  - mcp_config.json (stdio -> premiere-pro-studio)                 |
|  - rules/AGENTS.md (safety & QC guardrails)                       |
|  - skills/* (6 progressive-disclosure editing playbooks)          |
+---------------------------------+---------------------------------+
                                  | MCP over stdio
                                  v
+-------------------------------------------------------------------+
| Node.js / TypeScript MCP Server (packages/mcp-server)             |
|  - Tool Registry (profile: core | standard | full)                |
|  - SafetyGuard (auto-snapshot, dryRun, post-mutation verify)      |
|  - MacroStore (%LOCALAPPDATA%\PremiereProStudioMCP\macros\)       |
+----------------+--------------------------------+-----------------+
                 |                                |
                 | WebSocket (127.0.0.1:37219)    | stdio JSON-RPC 2.0
                 v                                v
+--------------------------------+   +------------------------------+
| BridgeHub (packages/bridge-hub)|   | Python Media & AI Worker     |
|  - Session discovery file      |   | (packages/media-worker)      |
|  - Capability Router           |   |  - FFmpeg / FFprobe          |
|    (UXP primary -> CEP fallback|   |  - faster-whisper (CUDA/CPU) |
|     without blind mutation     |   |  - OpenCV Smart Reframe      |
|     retries)                   |   |  - ASS/ProRes Alpha Captions |
+-------+----------------+-------+   |  - Beat/Scene/Viral/Podcast  |
        |                |           +------------------------------+
        v                v
+---------------+  +---------------+
| UXP Bridge    |  | CEP Bridge    |
| (Premiere 25+)|  | (ExtendScript |
| manifest v5   |  |  + guarded QE |
| async DOM     |  |  fallback)    |
+---------------+  +---------------+
```

## 2. Routing Policy Between UXP & CEP
1. Both extensions connect independently to `ws://127.0.0.1:<port>` and send a `hello` handshake declaring `backend` (`"uxp"` or `"cep"`), `premiereVersion`, and `capabilities[]` dynamically probed at runtime.
2. For each bridge command, `BridgeHub` checks the required `CapabilityId`:
   - If `preferredBackend` is `"uxp"` or `"cep"`, route strictly to that backend if connected and capable.
   - If `"auto"` (default): prefer `uxp` when connected and capable; otherwise route to `cep` if connected and capable.
3. **Never blind-retry mutations:** If a mutating command fails or times out after dispatch, the router MUST NOT automatically re-execute it on the alternate backend; instead it returns `status: "committed_unverified"` or `"failed"` with full diagnostics.

## 3. Discovery & Storage Paths (Windows)
- Session discovery: `%LOCALAPPDATA%\PremiereProStudioMCP\bridge-session.json`
- Media analysis cache: `%LOCALAPPDATA%\PremiereProStudioMCP\cache\`
- User macros: `%LOCALAPPDATA%\PremiereProStudioMCP\macros\`
- Rendered captions / frame extracts: `%LOCALAPPDATA%\PremiereProStudioMCP\artifacts\`

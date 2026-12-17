# SPEC-07 — Antigravity Plugin, Rules, Skills & Macro Engine

## Scope
- Persistent Macro Store (`macro_manage`, `macro_run`) with 4 built-in workflows (`youtube-talking-head-prep`, `reels-9x16-pipeline`, `podcast-audio-chain`, `punch-in-zoom-cut`).
- Native Antigravity Plugin bundle (`antigravity-plugin/`) following Antigravity's plugin schema:
  - `plugin.json` (valid top-level fields only, `name: "premiere-pro-studio"`)
  - `assets/logo.svg`
  - `mcp_config.json` (stdio server `premiere-pro-studio`)
  - `rules/AGENTS.md` (always-on editorial safety & visual QC rules)
  - 6 Skills (`rough-cut`, `smart-reframe`, `animated-captions`, `viral-clips`, `color-and-audio`, `project-and-motion`)
- PowerShell installers & environment verifier in `scripts/`.

## MCP Tools Covered
- `macro_manage`
- `macro_run`

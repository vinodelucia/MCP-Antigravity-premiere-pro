# Changelog

All notable changes to **Premiere Pro Studio MCP** are documented in this file.

## [4.2.0] — 2026-12-29

### Added
- **Clean Modular Architecture ("Rack"):** reorganized into `src/{auth,database,apis,backend,frontend,services}`, `tests/{ts,py}`, `infra/{presets,scripts}`, `docs/` and `.pipeline/`.
- **26 Cohesive MCP Super-Tools:** consolidated 100% of the 52 legacy capabilities into 26 action-oriented super-tools (~45% lower fixed schema token overhead per turn, staying below client tool ceilings).
- **8 Modular ES3 ExtendScript Modules:** split monolithic `host.jsx` into 8 maintainable ES3 files (`src/services/premiere-cep/jsx/*.jsx`) compiled with automated ES3 lint (`HOST_JSX_ES3_ISSUES: NONE`, 33 handlers).
- **GitHub Actions CI (`.github/workflows/ci.yml`):** automated ES3 lint, Apple Glass sync, TypeScript build, Vitest (17 tests), and Python `unittest` (12 tests) on every push/PR.
- **White-Label Production Seeds & AME Preset:** 6 Brand Kits, 2 Style Profiles (`high-retention-ads-style`, `corporate-ads-pro`), and `Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr`.

### Changed
- **Exact UXP Capability Probing (`src/services/premiere-uxp/main.js`):** `probeCapabilities()` now advertises only `project.read` and `sequence.read`, eliminating unnecessary roundtrips before CEP fallback.
- **Windows PowerShell DX:** `infra/scripts/setup-machine.ps1` uses `npm.cmd` to avoid `ExecutionPolicy` blocks.
- **Portfolio README:** updated to English GitHub Aesthetic with CI badge, architecture diagram, and 3-step quick start.

### Fixed (Production Hardening)
- True-alpha `.mov` animated captions via `qtrle -pix_fmt argb` with automated transparency validation.
- `pproEnsureActiveSequence(seq)` guard before QE DOM operations (`razor`, `batch_keep_ranges`, transitions, voice polish).
- `timeline.manageTracks` (`addVideoTracks`/`addAudioTracks`) and `timeline.insertMedia` audio track (`A2+`) support.
- `mogrt.manage(action="update")` JSON Capsule `textEditValue` + `fontTextRunLength` updates.
- `PPRO_JSON.stringify` stripping control characters (`\u0003`) from Lumetri Color components.
- Multilingual transition resolution (EN/PT-BR/ES) and `TrackItem.move(Time)` compatibility.

---

## [3.1.0-legacy] — 2026-12-19
- Legacy monorepo release (`packages/*`, `extensions/*`, 52 MCP tools) preserved under Git tag `v3.1.0-legacy`.

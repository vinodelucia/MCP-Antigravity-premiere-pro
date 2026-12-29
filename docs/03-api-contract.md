# 03 — Contratos de API & Mapeamento Integral (v4.2 · 26 Super-Tools)

Fonte oficial de contrato para a Onda 3. Nenhuma funcionalidade da `v3.1.0` ou da `v4.1` é perdida — todas as 52 capacidades originais estão mapeadas nas **26 super-tools** abaixo.

---

## 1. Contrato MCP — As 26 Super-Tools (`src/backend/mcp/tools/`)

### Grupo A — Sistema, Segurança & Macros (`tools/system.ts` — 4 tools)
1. `premiere_session` (`status | capabilities | hardware_profile | estimate_cost`)
2. `premiere_backup` (`snapshot | list | restore`)
3. `premiere_batch` (`calls[]`, `autoBackup`, `dryRun`)
4. `premiere_macro` (`list | save | delete | run`)

### Grupo B — Projeto & Exportação (`tools/project.ts` — 3 tools)
5. `project_inspect` (`tree | find`)
6. `project_assets` (`organize_bins | import_media | set_label | rename | attach_proxy | move_to_bin`)
7. `project_export` (`mode: ame | direct`, `outputPath`, `presetPath`, `workArea`)

### Grupo C — Timeline & Cortes (`tools/timeline.ts` — 5 tools)
8. `sequence_manage` (`inspect | create | clone | style_snapshot`)
9. `timeline_edit` (`mode: edit_clips | insert_media`, incluindo suporte `trackType: "audio"` para `A2+`)
10. `timeline_utility` (`set_playhead | manage_tracks (incl. addVideoTracks/addAudioTracks) | markers_list | markers_create | markers_clear`)
11. `timeline_fcpxml` (`mediaPath`, `keepRanges[]`, `sequenceName`)
12. `timeline_auto_podcast` (`audioPaths[]`, `applyToSequence`)

### Grupo D — Efeitos, Motion, Cor, Áudio & Análise (`tools/media-fx.ts` — 5 tools)
13. `clip_effects` (`list_available | inspect | add | apply_transition (multilíngue) | mogrt_import | mogrt_update (JSON Capsule)`)
14. `clip_motion` (`parameters_keyframes | auto_zoom`)
15. `color_lumetri` (`apply | auto_match`)
16. `audio_mix` (`mix_duck | analyze_loudness | voice_polish | sync_multicam`)
17. `media_analyze` (`preprocess | beats_and_scenes`)

### Grupo E — IA: Decupagem, Social, QC & Estilo (`tools/ai-edit.ts`, `ai-social.ts`, `ai-meta.ts` — 9 tools)
18. `ai_transcribe` (Whisper + Glossário)
19. `ai_rough_cut` (`cut_by_phrase | detect_silences | remove_fillers | detect_bad_takes`)
20. `ai_stringout` (montagem narrativa)
21. `ai_broll` (local + Pexels/Pixabay + V2 + AutoSFX)
22. `ai_smart_reframe` (`9:16 | 1:1 | 4:5` + Split-Screen 2 pessoas)
23. `ai_captions` (5 estilos alpha `.mov` `qtrle argb` validado)
24. `ai_viral` (`find_clips | discover_package | assemble_package`)
25. `ai_qc_and_publish` (`inspect_frames | technical_qc | publish_package`)
26. `ai_profile_and_style` (`kit_*` + `style_*` com seeds white-label `corporate-ads-pro` e `high-retention-ads`)

---

## 2. Matriz Exata de Capabilities UXP vs. CEP (`v4.2`)

| Backend | Métodos Implementados | Capabilities Anunciadas no Handshake |
| :--- | :--- | :--- |
| **UXP (`src/services/premiere-uxp/main.js`)** | `system.ping`, `system.info`, `project.inspect`, `sequence.inspect` | `['project.read', 'sequence.read']` (apenas quando `ppro.Project` / `ppro.Sequence` disponíveis) |
| **CEP (`src/services/premiere-cep/host.jsx`)** | Todos os **33 métodos** (leitura + escrita completa, QE DOM protegido por `pproEnsureActiveSequence`, sanitização `\u0003` em `PPRO_JSON`) | Conjunto completo de leitura e escrita (`project.*`, `sequence.*`, `timeline.*`, `effects.*`, `keyframes.*`, `markers.*`, `playhead.*`, `export.*`, `backups.*`) |

---

## 3. Contrato do Python Media Worker (29 métodos) & `src/database/`
- **Stdio JSON-RPC 2.0:** 1 linha JSON por mensagem em `stdout`; logs exclusivamente em `stderr`.
- **`src/apis/stock_media.py`:** `fetch_stock_video(query, orientation, provider, cache_dir, pexels_api_key, pixabay_api_key)`.
- **`src/database/seeds/` (White-label):**
  - Brand Kits (6): `default-reels-br`, `youtube-editorial`, `podcast-pro`, `vsl-ads-performance`, `high-retention-ads`, `corporate-ads-pro`.
  - Style Profiles (2): `high-retention-ads-style`, `corporate-ads-pro`.
- **Preset AME:** `infra/presets/Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr`.

---

## 4. Entrypoints Oficiais (`v4.2`)
- **MCP Server:** `node dist/backend/mcp/index.js`
- **Build Completo:** `npm.cmd run build` (`build:jsx` + `sync:panel` + `tsc -p tsconfig.json`)
- **Testes TS:** `npm.cmd test` (`vitest run`)
- **Testes Python:** `$env:PYTHONPATH="src\services\media-worker\src;src"; python -m unittest discover -s tests\py -v`

---
name: project-and-motion
description: Organização de bins, AutoZoom, beat-sync, MOGRTs, macros reutilizáveis e exportação em lote via Media Encoder.
---

# Skill: Organização, Motion, Beat-Sync, MOGRTs & Exportação

## Organização & Macros
- Use `project_assets(action="organize_bins")` para estruturar `01_RAW`, `02_AUDIO`, `03_BROLL`, `04_GRAPHICS`, `05_SEQUENCES`, `99_EXPORTS`.
- Use `premiere_macro(action="list"|"save"|"delete")` e `premiere_macro(action="run")` para automatizar rotinas recorrentes (ex.: `youtube-talking-head-prep`, `reels-9x16-pipeline`).

## Motion, AutoZoom, AutoB-Roll & Beat-Sync
- Use `media_analyze(action="beats_and_scenes")` com `addMarkersToSequence: true` para marcar batidas musicais (BPM) e cortes de cena na timeline.
- Use `clip_motion(action="auto_zoom")` com `mode: "single"` para um punch-in pontual, ou `mode: "sequence_rhythmic"` (`pattern: "punch_in_out" | "alternating_cuts" | "slow_push"`, opcionalmente com `transcriptPath`) para dinamizar automaticamente um vídeo talking-head inteiro preservando a escala base de cada clipe.
- Use `ai_broll` para detectar janelas de B-Roll na transcrição, casar com `localLibraryDirs` (ou APIs `pexels`/`pixabay` se configuradas) e inserir direto na trilha `V2` com `applyToTimeline: true`, scale-to-fill, `Cross Dissolve` e proteção automática das trilhas de áudio.
- Use `clip_effects(action="apply_transition")` para `Cross Dissolve` / `Constant Power` e `clip_effects(action="mogrt_import"|"mogrt_update")` para importar e preencher títulos `.mogrt`.

## Exportação
- Use `project_export` (`mode: "ame"` para fila no Adobe Media Encoder sem travar o Premiere, ou `mode: "direct"` para exportação imediata).

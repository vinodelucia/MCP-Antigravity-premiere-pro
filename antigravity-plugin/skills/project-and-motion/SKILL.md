---
name: project-and-motion
description: Organização de bins, AutoZoom, beat-sync, MOGRTs, macros reutilizáveis e exportação em lote via Media Encoder.
---

# Skill: Organização, Motion, Beat-Sync, MOGRTs & Exportação

## Organização & Macros
- Use `project_organize_bins` para estruturar `01_RAW`, `02_AUDIO`, `03_BROLL`, `04_GRAPHICS`, `05_SEQUENCES`, `99_EXPORTS`.
- Use `macro_manage` e `macro_run` para automatizar rotinas recorrentes (ex.: `youtube-talking-head-prep`, `reels-9x16-pipeline`).

## Motion, AutoZoom, AutoB-Roll & Beat-Sync
- Use `media_beat_and_scene_detect` com `addMarkersToSequence: true` para marcar batidas musicais (BPM) e cortes de cena na timeline.
- Use `clip_auto_zoom` com `mode: "single"` para um punch-in pontual, ou `mode: "sequence_rhythmic"` (`pattern: "punch_in_out" | "alternating_cuts" | "slow_push"`, opcionalmente com `transcriptPath`) para dinamizar automaticamente um vídeo talking-head inteiro preservando a escala base de cada clipe.
- Use `ai_suggest_broll_slots` para detectar janelas de B-Roll na transcrição, casar com `localLibraryDirs` (ou APIs `pexels`/`pixabay` se configuradas) e inserir direto na trilha `V2` com `applyToTimeline: true`, scale-to-fill, `Cross Dissolve` e proteção automática das trilhas de áudio.
- Use `timeline_apply_transitions` para `Cross Dissolve` / `Constant Power` e `mogrt_manage` para importar e preencher títulos `.mogrt`.

## Exportação
- Use `project_export` (`mode: "ame"` para fila no Adobe Media Encoder sem travar o Premiere, ou `mode: "direct"` para exportação imediata).

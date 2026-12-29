---
name: color-and-audio
description: Correção de cor Lumetri, análise de loudness EBU R128, normalização/ducking de áudio e AutoPodcast multicâmera.
---

# Skill: Cor (Lumetri), Áudio (LUFS/Ducking) & AutoPodcast

## Fluxo de Cor (Lumetri)
1. Inspecione a sequência (`sequence_manage(action="inspect")`) e capture frames de referência com `ai_qc_and_publish(action="inspect_frames")` para avaliar exposição, contraste, temperatura e saturação.
2. Aplique ajustes com `color_lumetri` (exposição, contraste, realces, sombras, brancos, pretos, temperatura, matiz, saturação, vibração).
3. Inspecione novamente com `ai_qc_and_publish(action="inspect_frames")` para confirmar o resultado visual.

## Fluxo de Áudio & Loudness
1. Analise o clipe de áudio com `audio_mix(action="analyze_loudness")` (`targetLufs: -14` para YouTube/Reels, `-16` para Podcast, `-23` para Broadcast).
2. Se desejar aplicar automaticamente, use `applyGainToClip: true` ou ajuste manualmente via `audio_mix(action="mix_duck", gainDb)`.
3. Para trilha musical sob voz, obtenha os trechos de fala (via `ai_rough_cut(action="detect_silences")` -> `keepRanges`) e passe-os em `audio_mix(action="mix_duck", duckingRanges)` na trilha de música (`duckDb: -16`, `fadeSec: 0.25`).

## Fluxo AutoPodcast (Multicâmera)
1. Passe os arquivos de áudio sincronizados de cada microfone em `timeline_auto_podcast` (`minShotSec: 2.0`, `switchMarginDb: 3.5`).
2. Revise os segmentos calculados e ative `applyToSequence: true` com `autoBackup: true` para aplicar os cortes na timeline.

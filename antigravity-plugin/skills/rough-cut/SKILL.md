---
name: rough-cut
description: Decupagem inteligente estilo AutoCut (AutoSilence + AutoRepeat + Rough Cut por transcrição) no Premiere Pro.
---

# Skill: Rough Cut & Decupagem Inteligente

Use este playbook quando o usuário quiser limpar silêncios, remover takes repetidos/erros de fala ou fazer um primeiro corte baseado no áudio/transcrição.

## Fluxo Padrão
1. Chame `premiere_status` e `sequence_inspect` para obter o `mediaPath` do clipe principal na sequência ativa.
2. **Transcrição:** Rode `ai_transcribe_media` (com cache ativo) para obter segmentos e timestamps por palavra.
3. **Detecção de Silêncios (`AutoSilence`):** Chame `ai_detect_silences` no arquivo de mídia (`thresholdDb: -35`, `minSilenceSec: 0.45`, `paddingBeforeSec: 0.08`, `paddingAfterSec: 0.08`).
4. **Detecção de Takes Repetidos (`AutoRepeat PRO`):** Chame `ai_detect_bad_takes` passando `transcriptPath` (detecta 2–5+ tentativas seguidas, frases-gatilho como *"peraí"*, *"de novo"*, *"errei"* e gaguejos dentro da mesma frase, preservando só o take final limpo com margem aprendida do seu `styleProfileId`).
5. **Preview (`dryRun`) & Aprovação:** Se o usuário não pediu aplicação direta, mostre quantos segundos de silêncio e quais erros/takes repetidos serão cortados.
6. **Aplicação 1-Shot Segura:** Chame `ai_detect_bad_takes(applyToTimeline: true, autoBackup: true, applyMicroCrossfades: true)` — ele corta na pasta `Backups`, aplica micro-crossfades Constant Power de 3 frames e salva um **Style Checkpoint** automático para aprender com eventuais ajustes manuais depois.

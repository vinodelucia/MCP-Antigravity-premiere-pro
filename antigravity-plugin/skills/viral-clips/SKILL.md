---
name: viral-clips
description: Descoberta de cortes virais em vídeos longos (podcasts, aulas, YouTube) e montagem completa em 9:16 legendado.
---

# Skill: Identificação & Montagem de Cortes Virais

Use este playbook quando o usuário pedir para encontrar os melhores ganchos/cortes virais de um vídeo longo e transformá-los em Shorts/Reels prontos.

## Fluxo Padrão
1. Chame `ai_transcribe` no vídeo longo (usa cache se já transcrito).
2. Execute `ai_viral(action="find_clips")` (`minDurationSec: 20`, `maxDurationSec: 65`, `topK: 5`) para ranquear os melhores trechos por gancho inicial, ritmo de fala, pontuação e energia.
3. Apresente ao usuário os candidatos ranqueados com score, timestamps, frase de abertura e justificativa (ou siga direto para o Top 1/Top 3 se ele já tiver autorizado).
4. Para cada corte escolhido:
   - Crie marcadores na sequência principal com `timeline_utility(action="markers_create"|"markers_list"|"markers_clear")`.
   - Clone/recorte a janela escolhida em uma nova sequência `9:16` (`1080x1920`).
   - Aplique `ai_smart_reframe` (`targetAspect: "9:16"`, `applyToSequence: true`).
   - Gere legendas animadas com `ai_captions` (`style: "hormozi_pop"`).
   - Sugira pontos de B-Roll com `ai_broll` e aplique `clip_motion(action="auto_zoom")` no gancho inicial.
   - Faça QC visual final com `ai_qc_and_publish(action="inspect_frames")`.

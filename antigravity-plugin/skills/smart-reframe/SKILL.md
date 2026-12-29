---
name: smart-reframe
description: Reenquadramento inteligente de 16:9 para 9:16, 1:1 ou 4:5 com preenchimento total (zero barras pretas) e rastreamento de face.
---

# Skill: Smart Reframe Multi-Formato (16:9 -> 9:16 / 1:1 / 4:5)

Use este playbook quando o usuário pedir para adaptar vídeos horizontais para Reels, TikTok, Shorts (`9:16`), Feed quadrado (`1:1`) ou retrato (`4:5`) mantendo o rosto/assunto centralizado e o quadro 100% preenchido.

## Fluxo Padrão
1. Chame `sequence_manage(action="inspect")` para identificar a sequência de origem e o `mediaPath` do clipe principal.
2. Execute `ai_smart_reframe` com `targetAspect` (`9:16`, `1:1` ou `4:5`), `layout` (`"auto"`, `"single"` ou `"split_screen"` para 2 pessoas em cima/embaixo), `applyToSequence: true` e `applyToAllClips: true` (clona e redimensiona a sequência, garante preenchimento total sem barras pretas e aplica os keyframes de `Motion -> Position`, ou cria as duas metades `V1`/`V2` com `Crop` no modo split-screen).
3. Ajuste `extraZoomPct` (ex.: `5` a `12`) se desejar um enquadramento mais fechado ou margem extra para movimento.
4. **QC Visual Obrigatório:** Use `ai_qc_and_publish(action="inspect_frames")` no vídeo (com `contactSheet: true` e `drawSafeZones: true` para `9:16`) em 3 a 5 timestamps distribuídos ao longo do clipe para validar enquadramento e ausência de cortes estranhos.

---
name: editorial-standards
description: Guia editorial aprofundado por formato (YouTube/Educativo, Podcast/Entrevistas, Reels/Shorts Alta Retenção, Anúncios/VSLs) com parâmetros calibrados, Brand Kits e heurísticas de quando NÃO aplicar zoom, corte ou B-Roll.
---

# Padrões Editoriais & Calibragem por Formato (v3.0)

Use este guia sempre que iniciar uma edição sem especificação numérica exata do usuário, carregando o `Brand Kit` correspondente (`ai_profile_and_style(action="kit_*")(action="get", id=...)`).

---

## 1. Matriz de Calibragem por Formato

| Parâmetro | Educativo / YouTube (`youtube-editorial`) | Podcast / Entrevistas (`podcast-pro`) | Reels / Shorts (`default-reels-br`) | Anúncios / VSLs (`vsl-ads-performance`) |
| :--- | :--- | :--- | :--- | :--- |
| **Aspecto** | `16:9` (1920x1080 / 4K) | `16:9` (completo) + `9:16` (cortes) | `9:16` (1080x1920) | `9:16` ou `4:5` (Meta/TikTok Ads) |
| **Silêncios (`minSilenceSec`)** | `0.55s` (`-36 dB`, padding `0.10s`) | `0.65s` (`-38 dB`, preservar reações) | `0.30s` (`-34 dB`, padding `0.06s`) | `0.28s` (`-33 dB`, zero respiro morto) |
| **AutoFiller** | Remover apenas vícios longos (`ééé`, `hãã`); manter naturalidade | Conservar risadas e pauses de diálogo | Remover quase todos os vícios + micro-crossfade `3f` | Corte agressivo com micro-crossfade `3f` |
| **AutoZoom** | `slow_push` ou `punch_in_out` suave (`108%`, cada `12s`) | `alternating_cuts` (`10%`) ou troca de câmera (`minShotSec: 2.5s`) | `punch_in_out` (`115%`, cada `6s`) | `punch_in_out` (`116%`, cada `5s`, hook nos `0-2s`) |
| **AutoB-Roll** | A cada `9–12s` ilustrando conceitos/dados | Só em cortes virais ou citações externas | A cada `5s` (`slotDurationSec: 3.0s`) | A cada `4s` (`slotDurationSec: 2.5s`) |
| **Legendas** | `minimal_editorial` (`Segoe UI`, `52px`, minúsculas, sutil) | `karaoke_highlight` no corte; opcional no episódio | `hormozi_pop` (`Arial Black`, `74px`, caixa alta, auto-emoji) | `hormozi_pop` (`76px`, destaque `#FFE600`) |
| **AutoSFX (`A3`)** | Sutil (`-20 dB`) só em transições de capítulo/B-Roll | Desligado no papo principal | `whoosh`/`pop` (`-17 dB`) em zooms e B-Roll | `whoosh`/`pop`/`riser` (`-16 dB`) em ganchos e CTAs |
| **Loudness Meta** | `-14 LUFS` (TP `<= -1.0 dBTP`) | `-16 LUFS` (full) / `-14 LUFS` (Reels) | `-14 LUFS` (TP `<= -1.0 dBTP`) | `-14 LUFS` (fala forte na abertura) |

---

## 2. Heurísticas de Editor Humano — "Quando NÃO Usar"

1. **NÃO aplicar `AutoZoom` agressivo quando houver:**
   - **Compartilhamento de tela, slide, planilha ou gráfico pequeno:** zoom centralizado corta títulos e números nas bordas. Use `slow_push` leve (`<= 105%`) ou mantenha `100%`.
   - **Enquadramento já muito fechado (*close-up* no queixo/testa):** antes de aplicar `targetScale > 110%`, rode `ai_qc_and_publish(action="inspect_frames")` para conferir margem acima da cabeça.
2. **NÃO aplicar `AutoSilence` cego sem verificar trilhas paralelas:**
   - Se houver música ou trilha ambiente em `A2`/`A3`, **trave `A2`/`A3` primeiro** (`timeline_utility(action="manage_tracks", trackType="audio", trackIndex=1, locked=true)`).
   - Em vídeos emocionais, *storytelling* ou pausas dramáticas antes de uma revelação, suba `minSilenceSec` para `0.85s–1.2s` para não matar o peso dramático.
3. **NÃO colocar legenda sobre áreas de UI do TikTok/Reels/Shorts:**
   - Sempre valide `9:16` com `ai_qc_and_publish(action="inspect_frames", contactSheet=true, drawSafeZones=true)`. Em `marginV`, mantenha a legenda acima do terço inferior (`height * 0.22` a `0.26`) onde ficam descrição e botões de curtir.
4. **NÃO usar `batch_keep_ranges` via ExtendScript para > 80 micro-cortes:**
   - Acima de ~80 keepRanges, prefira `timeline_fcpxml` (`xmeml v4`), que importa uma timeline limpa em segundos sem risco de timeout no ExtendScript.
5. **Sempre passe `brandKitId` ou `glossary` ao Whisper:**
   - Em vídeos técnicos/corporativos/clientes recorrentes, usar `glossary` (ex.: `["EBITDA", "Capital de Giro Líquido", "LTV"]`) evita erros de transcrição que quebrariam `ai_rough_cut(action="cut_by_phrase")` e legendas.

---

## 3. Regra de Escalonamento Editorial
- **Hydrogen Low** executa perfeitamente: `media_analyze(action="preprocess")`, `ai_rough_cut(action="cut_by_phrase")`, `ai_rough_cut(action="detect_silences")`, `ai_rough_cut(action="remove_fillers")`, `clip_motion(action="auto_zoom")`, `ai_smart_reframe`, `ai_captions`, `color_lumetri`, `ai_qc_and_publish(action="technical_qc")`, `ai_qc_and_publish(action="publish_package")`.
- **Peça aprovação para subir para Hydrogen Medium/High ou Neon** (`premiere_session(action="estimate_cost")`) quando precisar: julgar narrativa em vídeos > 25 min (`ai_viral(action="find_clips")` / `ai_stringout`), corrigir múltiplos erros contínuos em podcast ou decidir cortes criativos em VSLs complexas.

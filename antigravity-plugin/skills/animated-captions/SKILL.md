---
name: animated-captions
description: Geração de legendas animadas variadas (Hormozi Pop, Karaoke, Box Bounce, Editorial, Cinema) com overlay alpha importado para a timeline.
---

# Skill: Legendas Animadas Variadas

Use este playbook para criar legendas dinâmicas com destaque palavra-a-palavra, auto-emoji e render transparente importado diretamente sobre o vídeo no Premiere Pro.

## Estilos Disponíveis
- `hormozi_pop`: Negrito impacto, 2–4 palavras, palavra ativa com pop/destaque vibrante + emojis.
- `karaoke_highlight`: Preenchimento contínuo estilo karaokê.
- `box_bounce`: Bloco com fundo contrastado e entrada elástica.
- `minimal_editorial`: Tipografia limpa moderna com fade suave.
- `cinema_fade`: Estilo clássico cinematográfico centralizado.

## Fluxo Padrão
1. Inspecione a sequência (`sequence_manage(action="inspect")`) para obter `width`, `height`, `fps` e `mediaPath`.
2. Gere a transcrição word-level com `ai_transcribe` (ou deixe `ai_captions` transcrever).
3. Chame `ai_captions` com o `style` escolhido, `width`/`height`/`fps` da sequência alvo, `renderMov: true` e `importToSequence: true` (em uma trilha de vídeo superior, ex.: `videoTrackIndex: 3` para `V4`).
   - **Guardrail Windows/Premiere 2027:** o worker renderiza automaticamente em **`qtrle -pix_fmt argb`** com `colorchannelmixer=aa=0,ass='...':alpha=1` e valida `alphaZeroPct` (nunca importe `.mov` com fundo preto opaco). Sempre trime o clipe de legenda exatamente no `endSec` da sequência.
4. Também disponibilize os caminhos `.srt` e `.ass` caso o usuário queira editar o texto manualmente depois.
5. Chame `ai_qc_and_publish(action="inspect_frames")` com `drawSafeZones: true` (em `9:16`) para confirmar que a legenda não colide com botões de Reels/TikTok/Shorts.

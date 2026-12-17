---
name: premiere-troubleshooting
description: Guia de diagnóstico e solução de problemas práticos no Adobe Premiere Pro 2027 (VFR audio drift, mismatch de FPS, mídia offline, QE DOM indisponível, committed_unverified, True Peak alto, aliases multilíngues e falhas CUDA).
---

# Troubleshooting Avançado — Premiere Pro Studio

Consulte este guia sempre que uma ferramenta retornar erro, comportamento inesperado na timeline ou divergência visual no `ai_inspect_frames` / `ai_technical_qc`.

---

## 1. Áudio Dessincronizado em Vídeos de Celular (VFR — Variable Frame Rate)
- **Sintoma:** O corte começa sincronizado e vai perdendo sincronia ao longo de um vídeo gravado em iPhone/Android/OBS.
- **Diagnóstico:** Rode `ai_preprocess_video` ou verifique o `fps` retornado vs `r_frame_rate` (ex.: 29.87 fps irregulares).
- **Solução Recomendada:** Alerte o usuário sobre VFR antes de fazer centenas de cortes cirúrgicos e converta/transcodifique a mídia para CFR (Constant Frame Rate, ex.: `ffmpeg -i in.mp4 -vf fps=30 -c:v h264_nvenc -c:a aac -ar 48000 out_cfr.mp4`) ou ative proxies em CFR antes de importar.

## 2. Sequência em FPS Diferente da Mídia (23.976 / 29.97 / 60 fps)
- **Sintoma:** Duração ou posição de keyframes em `xmeml v4` ou `transitions.apply` levemente deslocada por 1–2 frames.
- **Solução:** Inspecione `sequence_inspect` antes e passe explicitamente `fps`, `width` e `height` ao `timeline_generate_fcpxml`. Em `clip_parameters_and_keyframes`, lembre que `timeMode: "clip_relative"` soma automaticamente `clip.inPoint.seconds` para respeitar clipes já cortados.

## 3. Erro `committed_unverified` ou Timeout em Mutações
- **Regra absoluta:** **NUNCA repita a mutação às cegas.**
- **Diagnóstico:** Chame `sequence_inspect(includeComponents=false)` imediatamente para verificar se o corte/efeito foi aplicado parcialmente ou se o Premiere estava salvando/travado em diálogo modal.
- Se um projeto está sem sequência ativa ou tem janela modal aberta (ex.: "Missing Media" / "Conform Audio"), peça ao usuário para fechar o diálogo no Premiere antes de continuar.

## 4. `QE DOM unavailable` ou Efeito/Transição Não Encontrado (PT-BR vs EN-US)
- **Sintoma:** `transitions.apply` ou `effects.manage` falha por nome localizado (ex.: Premiere instalado em Português ou Espanhol).
- **Solução:**
  1. Chame `effects_list_available` para inspecionar os nomes exatos instalados na máquina atual.
  2. O `host.jsx` já resolve aliases multilíngues para `Motion`/`Movimento`, `Opacity`/`Opacidade`, `Lumetri Color`/`Cor de Lumetri`, `Volume`, `Crop`/`Cortar` e `Constant Power`/`Potência constante`. Para efeitos de terceiros (ex.: Sapphire/Boris), passe o nome exato retornado por `effects_list_available`.

## 5. True Peak Acima de `-1.0 dBTP` ou Clipagem após Normalização
- **Sintoma:** `ai_technical_qc` reporta `True Peak alto (> -1.0 dBTP)` após subir o ganho em dB para atingir `-14 LUFS`.
- **Causa:** Picos de consoantes/palmas bateram em 0 dBFS ao aplicar ganho linear uniforme.
- **Solução:** Chame `audio_voice_polish` (que aplica `Dynamics` + `Parametric Equalizer`) ou reduza `gainDb` em `audio_mix_manage` em 2 dB e habilite um Limiter (`Hard Limiter` / `Limitador rígido` em `-1.0 dB` via `clip_effects_manage`).

## 6. B-Roll ou Split-Screen Sobrescreveu o Áudio da Timeline
- **Prevenção integrada:** `timeline.insertBrollBatch` e `timeline.applyReframe` (modo split-screen) **travam todas as trilhas de áudio automaticamente** antes de inserir clipes em `V2` e restauram os cadeados no final.
- **Se ocorreu em inserção manual (`timeline_insert_media`):** trave `A1` via `timeline_manage_tracks(trackType="audio", trackIndex=0, locked=true)` antes de inserir o arquivo de vídeo em `V2`, ou desfaça reabrindo o backup automático pelo botão **Backups** do painel Apple Glass.

## 7. Mídia Offline ou Caminho com Caracteres Especiais no Windows
- Evite aspas ou quebras de linha em nomes de arquivos. Se `ai_suggest_broll_slots` não achar vídeos em `localLibraryDirs`, confirme que as extensões são `.mp4/.mov/.mkv/.m4v/.webm/.jpg/.png` e que o nome do arquivo/pasta pai contém palavras em português ou inglês relacionadas ao tema (sem depender só de códigos numéricos como `C0042.mp4`).

## 8. Falha de CUDA / VRAM Baixa ao Rodar Whisper
- **Sintoma:** Máquina secundária sem GPU NVIDIA ou VRAM < 4 GB.
- **Comportamento:** `transcribe.py` faz fallback automático para `cpu` (`int8`) sem quebrar o comando. Para acelerar em notebooks CPU-only, chame `system_hardware_profile` e prefira `modelSize: "tiny"` ou `"base"`.

---
name: premiere-troubleshooting
description: Guia de diagnóstico e solução de problemas práticos no Adobe Premiere Pro 2027 (VFR audio drift, mismatch de FPS, mídia offline, QE DOM indisponível, committed_unverified, True Peak alto, aliases multilíngues e falhas CUDA).
---

# Troubleshooting Avançado — Premiere Pro Studio

Consulte este guia sempre que uma ferramenta retornar erro, comportamento inesperado na timeline ou divergência visual no `ai_qc_and_publish(action="inspect_frames")` / `ai_qc_and_publish(action="technical_qc")`.

---

## 1. Áudio Dessincronizado em Vídeos de Celular (VFR — Variable Frame Rate)
- **Sintoma:** O corte começa sincronizado e vai perdendo sincronia ao longo de um vídeo gravado em iPhone/Android/OBS.
- **Diagnóstico:** Rode `media_analyze(action="preprocess")` ou verifique o `fps` retornado vs `r_frame_rate` (ex.: 29.87 fps irregulares).
- **Solução Recomendada:** Alerte o usuário sobre VFR antes de fazer centenas de cortes cirúrgicos e converta/transcodifique a mídia para CFR (Constant Frame Rate, ex.: `ffmpeg -i in.mp4 -vf fps=30 -c:v h264_nvenc -c:a aac -ar 48000 out_cfr.mp4`) ou ative proxies em CFR antes de importar.

## 2. Sequência em FPS Diferente da Mídia (23.976 / 29.97 / 60 fps)
- **Sintoma:** Duração ou posição de keyframes em `xmeml v4` ou `transitions.apply` levemente deslocada por 1–2 frames.
- **Solução:** Inspecione `sequence_manage(action="inspect")` antes e passe explicitamente `fps`, `width` e `height` ao `timeline_fcpxml`. Em `clip_motion(action="parameters_keyframes")`, lembre que `timeMode: "clip_relative"` soma automaticamente `clip.inPoint.seconds` para respeitar clipes já cortados.

## 3. Erro `committed_unverified` ou Timeout em Mutações
- **Regra absoluta:** **NUNCA repita a mutação às cegas.**
- **Diagnóstico:** Chame `sequence_manage(action="inspect", includeComponents=false)` imediatamente para verificar se o corte/efeito foi aplicado parcialmente ou se o Premiere estava salvando/travado em diálogo modal.
- Se um projeto está sem sequência ativa ou tem janela modal aberta (ex.: "Missing Media" / "Conform Audio"), peça ao usuário para fechar o diálogo no Premiere antes de continuar.

## 4. `QE DOM unavailable` ou Efeito/Transição Não Encontrado (PT-BR vs EN-US)
- **Sintoma:** `transitions.apply` ou `effects.manage` falha por nome localizado (ex.: Premiere instalado em Português ou Espanhol).
- **Solução:**
  1. Chame `clip_effects(action="list_available")` para inspecionar os nomes exatos instalados na máquina atual.
  2. O `host.jsx` já resolve aliases multilíngues para `Motion`/`Movimento`, `Opacity`/`Opacidade`, `Lumetri Color`/`Cor de Lumetri`, `Volume`, `Crop`/`Cortar` e `Constant Power`/`Potência constante`. Para efeitos de terceiros (ex.: Sapphire/Boris), passe o nome exato retornado por `clip_effects(action="list_available")`.

## 5. True Peak Acima de `-1.0 dBTP` ou Clipagem após Normalização
- **Sintoma:** `ai_qc_and_publish(action="technical_qc")` reporta `True Peak alto (> -1.0 dBTP)` após subir o ganho em dB para atingir `-14 LUFS`.
- **Causa:** Picos de consoantes/palmas bateram em 0 dBFS ao aplicar ganho linear uniforme.
- **Solução:** Chame `audio_mix(action="voice_polish")` (que aplica `Dynamics` + `Parametric Equalizer`) ou reduza `gainDb` em `audio_mix(action="mix_duck")` em 2 dB e habilite um Limiter (`Hard Limiter` / `Limitador rígido` em `-1.0 dB` via `clip_effects(action="inspect"|"add")`).

## 6. B-Roll ou Split-Screen Sobrescreveu o Áudio da Timeline
- **Prevenção integrada:** `timeline.insertBrollBatch` e `timeline.applyReframe` (modo split-screen) **travam todas as trilhas de áudio automaticamente** antes de inserir clipes em `V2` e restauram os cadeados no final.
- **Se ocorreu em inserção manual (`timeline_edit(mode="insert_media")`):** trave `A1` via `timeline_utility(action="manage_tracks", trackType="audio", trackIndex=0, locked=true)` antes de inserir o arquivo de vídeo em `V2`, ou desfaça reabrindo o backup automático pelo botão **Backups** do painel Apple Glass.

## 7. Mídia Offline ou Caminho com Caracteres Especiais no Windows
- Evite aspas ou quebras de linha em nomes de arquivos. Se `ai_broll` não achar vídeos em `localLibraryDirs`, confirme que as extensões são `.mp4/.mov/.mkv/.m4v/.webm/.jpg/.png` e que o nome do arquivo/pasta pai contém palavras em português ou inglês relacionadas ao tema (sem depender só de códigos numéricos como `C0042.mp4`).

## 8. Falha de CUDA / VRAM Baixa ao Rodar Whisper
- **Sintoma:** Máquina secundária sem GPU NVIDIA ou VRAM < 4 GB.
- **Comportamento:** `transcribe.py` faz fallback automático para `cpu` (`int8`) sem quebrar o comando. Para acelerar em notebooks CPU-only, chame `premiere_session(action="hardware_profile")` e prefira `modelSize: "tiny"` ou `"base"`.

## 9. Legendas `.mov` com Fundo Preto Opaco no Premiere 2027
- **Causa:** Uso de `prores_ks yuva444p10le` ou `ass='...'` sem `colorchannelmixer=aa=0` e `:alpha=1`.
- **Solução Definitiva (já aplicada em `ffmpeg_utils.py`):** Renderizar sempre com `qtrle -pix_fmt argb` usando `-vf "format=rgba,colorchannelmixer=aa=0,ass='...':alpha=1,format=argb"` e validar `alphaZeroPct > 85%` em frame amostral antes de importar.

## 10. Logo PNG ou Lettering Cortando no Topo / Saindo do Quadro
- **Causa:** Aplicar escala percentual alta sem checar as dimensões reais em pixels do PNG (ex.: `661×366` a `225%` = `824 px` de altura → sai `-77 px` acima do topo em `Y=0.31`).
- **Solução:** Sempre consultar dimensões/bbox reais do arquivo e garantir `posY * seqH - (imgH * scale/100)/2 >= 0.05 * seqH` e largura total `<= 0.90 * seqW`.

## 11. Cortes de Silêncio Picotando Palavras ou Cortando Sílabas Finais
- **Causa:** Limiar agressivo (`-48 dB`) ou corte sobre consoantes oclusivas/fricativas (`"cer-"`, `"-ri-a"`).
- **Solução:** Verificar RMS frame a frame (33 ms) em **ambas** as bordas exigindo `< -54 dB` com 3–4 frames de descida + 3 frames de subida; em pausas curtas ou bordas acima de `-50 dB`, não cortar.

## 12. Falha ao Inserir Trilha na `A2` ou Atualizar Texto em MOGRT BadEdits
- **Trilha `A2` ausente:** Chame `timeline_utility(action="manage_tracks", addAudioTracks=1)` antes de inserir a música com `timeline_edit(mode="insert_media", trackType="audio", audioTrackIndex=1)`.
- **MOGRT BadEdits:** `mogrt.manage(action="update")` na v4.1 já detecta automaticamente a propriedade JSON `AE.ADBE Capsule` (`textEditValue` + `fontTextRunLength`) quando recebe `properties: { text: "NOVO TEXTO" }`.

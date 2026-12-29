---
name: delivery-qc-and-brand
description: Auto-briefing do vídeo, governança de hardware/custo, AutoFiller com micro-crossfades, pacote viral OpusClip, stringout narrativo, Brand Kits portáveis, FCPXML, AutoSync multicâmera e QC técnico pré-entrega.
---

# Skill: Estúdio Avançado, Brand Kits & QC Pré-Entrega

## 1. Auto-Briefing & Perfil de Hardware
- Use `premiere_session(action="hardware_profile")` em máquinas novas para verificar GPU/VRAM e encoders (`nvenc`/`qsv`/`libx264`).
- Use `media_analyze(action="preprocess")` logo ao abrir uma mídia/sequência para resumir resolução, FPS, loudness (LUFS), economia estimada de silêncios e tópico falado (reutilizando o cache nas etapas seguintes).
- Antes de tarefas complexas ou longas, rode `premiere_session(action="estimate_cost")` e peça aprovação do usuário caso `requiresUserApproval` seja `true`.

## 2. Brand Kits Portáveis (`ai_profile_and_style(action="kit_*")`)
- Liste ou aplique padrões (`default-reels-br`, `youtube-editorial`, `podcast-pro`) para criar bins (incluindo `Backups`) e alinhar estilo de legenda, aspect ratio e meta de LUFS.

## 3. AutoFiller, Stringout & FCPXML Massivo
- `ai_rough_cut(action="remove_fillers")`: detecta e corta vícios de fala (`éé`, `hã`, `tipo`, `né`, `um`, `uh`) aplicando automaticamente micro-crossfades de áudio (`Constant Power` de 3 frames) para zero cliques.
- `ai_stringout`: seleciona e ordena trechos por palavras-chave/duração-alvo a partir de `transcriptPath` (sempre rode com `dryRun: true` primeiro para revisão editorial).
- `timeline_fcpxml`: quando houver dezenas/centenas de cortes (`keepRanges[]`), gere um XML nativo do Premiere (`xmeml v4`) e importe direto no projeto — muito mais rápido que centenas de cortes `razor`.

## 4. Pacote Viral (OpusClip), Multi-Cam & Voice Polish
- `ai_viral(action="discover_package"|"assemble_package")(phase="discover")` -> apresente os candidatos ao usuário -> `ai_viral(action="discover_package"|"assemble_package")(phase="assemble", approvedClips=[...])`.
- `audio_mix(action="sync_multicam")`: alinha múltiplas câmeras/gravadores via correlação de waveform.
- `audio_mix(action="voice_polish")`: aplica cadeia de limpeza de voz + ganho + micro-crossfades.

## 5. QC Técnico Pré-Entrega & Exportação Padrão (`ai_qc_and_publish` + `project_export`)
- Antes de enviar para o Media Encoder (`project_export`), rode `ai_qc_and_publish(action="technical_qc")` para detectar gaps, *flash frames*, clipes desativados, trilhas mutadas, *black frames* e áudio acima de `-1.0 dBTP` / fora da meta LUFS.
- Sempre passe **`workArea: 0`** (*Entire Sequence*) ao `project_export` para não exportar apenas uma seleção parcial.
- O preset padrão de entrega de alta qualidade (`Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr` — Match Source H.264, CBR 50 Mbps, Profundidade Máxima, Qualidade Máxima) fica versionado em `infra/presets/` e é instalado automaticamente em `Documents\Adobe\Adobe Media Encoder\27.0\Presets\`.
- Após o render concluir, audite cada `.mp4` gerado com `ffprobe`, `blackdetect` (`0` segmentos pretos) e `ebur128`.

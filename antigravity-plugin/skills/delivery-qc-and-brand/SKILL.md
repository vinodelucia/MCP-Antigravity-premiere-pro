---
name: delivery-qc-and-brand
description: Auto-briefing do vídeo, governança de hardware/custo, AutoFiller com micro-crossfades, pacote viral OpusClip, stringout narrativo, Brand Kits portáveis, FCPXML, AutoSync multicâmera e QC técnico pré-entrega.
---

# Skill: Estúdio Avançado, Brand Kits & QC Pré-Entrega

## 1. Auto-Briefing & Perfil de Hardware
- Use `system_hardware_profile` em máquinas novas para verificar GPU/VRAM e encoders (`nvenc`/`qsv`/`libx264`).
- Use `ai_preprocess_video` logo ao abrir uma mídia/sequência para resumir resolução, FPS, loudness (LUFS), economia estimada de silêncios e tópico falado (reutilizando o cache nas etapas seguintes).
- Antes de tarefas complexas ou longas, rode `estimate_job_cost` e peça aprovação do usuário caso `requiresUserApproval` seja `true`.

## 2. Brand Kits Portáveis (`brand_kit_manage`)
- Liste ou aplique padrões (`default-reels-br`, `youtube-editorial`, `podcast-pro`) para criar bins (incluindo `Backups`) e alinhar estilo de legenda, aspect ratio e meta de LUFS.

## 3. AutoFiller, Stringout & FCPXML Massivo
- `ai_remove_fillers`: detecta e corta vícios de fala (`éé`, `hã`, `tipo`, `né`, `um`, `uh`) aplicando automaticamente micro-crossfades de áudio (`Constant Power` de 3 frames) para zero cliques.
- `ai_assemble_stringout`: seleciona e ordena trechos por palavras-chave/duração-alvo a partir de `transcriptPath` (sempre rode com `dryRun: true` primeiro para revisão editorial).
- `timeline_generate_fcpxml`: quando houver dezenas/centenas de cortes (`keepRanges[]`), gere um XML nativo do Premiere (`xmeml v4`) e importe direto no projeto — muito mais rápido que centenas de cortes `razor`.

## 4. Pacote Viral (OpusClip), Multi-Cam & Voice Polish
- `ai_build_viral_package(phase="discover")` -> apresente os candidatos ao usuário -> `ai_build_viral_package(phase="assemble", approvedClips=[...])`.
- `audio_sync_multicam`: alinha múltiplas câmeras/gravadores via correlação de waveform.
- `audio_voice_polish`: aplica cadeia de limpeza de voz + ganho + micro-crossfades.

## 5. QC Técnico Pré-Entrega (`ai_technical_qc`)
- Antes de enviar para o Media Encoder (`project_export`), rode `ai_technical_qc` para detectar gaps, *flash frames*, clipes desativados, trilhas mutadas, *black frames* e áudio acima de `-1.0 dBTP` / fora da meta LUFS.

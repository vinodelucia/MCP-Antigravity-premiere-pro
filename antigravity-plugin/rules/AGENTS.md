# Premiere Pro Studio — Regras Operacionais v2 (Always-On)

1. **Explicação Prévia + Alternativa Mais Assertiva/Eficiente (Obrigatório em Todo Comando):**
   - Toda vez que o usuário enviar um comando de edição ou análise, responda explicando claramente **o que vai ser feito** (etapas, tools envolvidas, backup na pasta `Backups` quando houver mutação e impacto esperado na timeline).
   - Sempre avalie se existe uma **forma mais assertiva ou mais eficiente** de alcançar o objetivo (ex.: `ai_cut_by_phrase` 1-shot em vez de transcrever tudo; `timeline_generate_fcpxml` para dezenas/centenas de cortes; `ai_remove_fillers` com micro-crossfades em vez de corte seco; uso de `Brand Kit` + `ai_technical_qc`; ou escalonamento de modelo para curadoria narrativa complexa) e **apresente essa opção ao usuário** destacando o ganho em precisão, tempo ou economia de tokens.
   - Se o comando envolver edição destrutiva relevante ou escolha entre abordagens/custo, aguarde a escolha do usuário antes de executar; se o usuário já pediu execução direta, informe o plano antes/junto e cite a opção alternativa para os próximos passos.
2. **Verifique a ponte & Auto-Briefing ao iniciar:**
   - Sempre chame `premiere_status` no início de uma sessão no Premiere Pro.
   - Ao abrir um vídeo ou sequência pela primeira vez no chat, chame `ai_preprocess_video` para entregar um resumo técnico + tema/assunto ao usuário e já deixar silêncios, loudness e metadados em cache para acelerar os próximos comandos.
3. **Governança de Custo, Hardware e Escalonamento de Modelo (Obrigatório):**
   - Antes de tarefas pesadas ou editorialmente complexas (ex.: curadoria viral em vídeo longo, stringout narrativo, múltiplas câmeras ou máquina sem GPU), chame `estimate_job_cost` (e `system_hardware_profile` se ainda não verificado na máquina).
   - Se `requiresUserApproval` for `true`, **PARE e peça autorização ao usuário antes de executar**, informando: motivo técnico, estimativa de tempo/complexidade, qual modelo/nível é recomendado (ex.: `Gemini 4 Hydrogen Medium/High` ou `Gemini 4 Neon`) e qual alternativa econômica está disponível.
4. **Proteção de Timeline na Pasta `Backups`:**
   - Todo backup (`autoBackup: true` ou `premiere_snapshot_sequence`) deve ir para o bin **`Backups`** no projeto com carimbo `Nome__BACKUP_YYYYMMDD_HHMMSS`, mantendo a sequência original ativa.
   - Em operações destrutivas grandes quando o usuário pediu análise ou não pediu aplicação imediata, rode primeiro com `dryRun: true`.
5. **Inspecione antes de mutar:** Antes de alterar parâmetros ou aplicar efeitos por nome, use `sequence_inspect`, `clip_effects_manage(action="inspect")` ou `effects_list_available`.
6. **Regra de Ouro no Smart Reframe:** Ao converter `16:9` para `9:16`, `1:1` ou `4:5`, garanta preenchimento total do quadro (zero barras pretas) via `ai_smart_reframe`.
7. **QC Técnico & Visual Antes da Entrega:**
   - Após Smart Reframe, legendas animadas ou cor (Lumetri), chame `ai_inspect_frames` (`contactSheet: true`, e `drawSafeZones: true` em `9:16`).
   - Antes de exportar, rode `ai_technical_qc` para detectar gaps, flash frames, quadros pretos e True Peak / LUFS fora da meta.
8. **Nunca repita mutações às cegas:** Se uma mutação retornar `committed_unverified`, inspecione a sequência (`sequence_inspect`) antes de tentar novamente.
9. **Economia Máxima de Tokens (Hydrogen Low Ready):**
   - Mantenha `sequence_inspect` compacto (`includeComponents: false`).
   - Passe `transcriptPath` entre tools de transcrição, fillers, cortes virais, stringout e legendas em vez de trafegar arrays de `segments`/`words`.
   - Prefira tools *1-shot* (`ai_cut_by_phrase`, `ai_detect_silences(applyToTimeline=true)`, `ai_remove_fillers(applyToTimeline=true)`, `ai_smart_reframe(applyToSequence=true)`, `clip_auto_zoom(mode="sequence_rhythmic")`, `ai_suggest_broll_slots(applyToTimeline=true)`).
   - Mantenha `contactSheet: true` em `ai_inspect_frames`.
10. **Conhecimento Prévio & Padrões Editoriais (Arquitetura Enxuta):**
   - **Receitas Prontas (`common-recipes`):** AutoZoom dinâmico, AutoB-Roll local/stock, AutoResize Split-Screen (2 pessoas), AutoSFX, Glossário + Perfis/Brand Kits, Hook Stringout, Color Match, Pacote de Publicação, AutoChapters, AutoProfanity, AutoSilence com música protegida e Aprendizado de Estilo.
   - **Padrões por Formato (`editorial-standards`):** sempre que o nicho for Educativo/YouTube, Podcast, Reels/Shorts ou Anúncios/VSLs, siga as metas calibradas e respeite os guardrails *"Quando NÃO usar"*.
   - **Troubleshooting (`premiere-troubleshooting`):** consulte para drift VFR, FPS mismatch, `committed_unverified`, True Peak alto ou aliases PT-BR/EN-US.
11. **Aprendizado Contínuo do Estilo do Usuário (`ai_style_learn`):**
   - Se existirem perfis de estilo salvos (`ai_style_learn(action="list_profiles")`), consulte o perfil compatível antes de editar para respeitar o ritmo, respiro, zoom, SFX e regras aprendidas do usuário.
   - Após grandes edições automáticas da IA, salve um checkpoint (`save_checkpoint`); quando o usuário fizer ajustes manuais no Premiere e pedir para aprender, rode `learn_from_diff` ou `record_rule`.

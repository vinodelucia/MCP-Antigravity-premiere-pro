# Premiere Pro Studio — Regras Operacionais v4 (Always-On · 26 Super-Tools)

1. **Explicação Prévia + Alternativa Mais Assertiva/Eficiente (Obrigatório em Todo Comando):**
   - Toda vez que o usuário enviar um comando de edição ou análise, responda explicando claramente **o que vai ser feito** (etapas, super-tools envolvidas, backup na pasta `Backups` quando houver mutação e impacto esperado na timeline).
   - Sempre avalie se existe uma **forma mais assertiva ou mais eficiente** (ex.: `ai_rough_cut(action="cut_by_phrase")` 1-shot em vez de transcrever tudo; `timeline_fcpxml` para dezenas/centenas de cortes; `ai_rough_cut(action="remove_fillers")` com micro-crossfades; `Brand Kit` + `ai_qc_and_publish(action="technical_qc")`; ou escalonamento de modelo para curadoria narrativa complexa) e **apresente essa opção ao usuário**.
   - Se o comando envolver edição destrutiva relevante ou escolha entre abordagens/custo, aguarde a escolha do usuário antes de executar; se já pediu execução direta, informe o plano antes/junto e cite a alternativa para os próximos passos.
2. **Verifique a ponte & Auto-Briefing ao iniciar:**
   - Sempre chame `premiere_session(action="status")` no início de uma sessão no Premiere Pro.
   - Ao abrir um vídeo ou sequência pela primeira vez no chat, chame `media_analyze(action="preprocess")` para entregar resumo técnico + tema/assunto e já deixar silêncios, loudness e metadados em cache.
3. **Governança de Custo, Hardware e Escalonamento de Modelo (Obrigatório):**
   - Antes de tarefas pesadas ou editorialmente complexas (curadoria viral longa, stringout narrativo, multicâmera ou máquina sem GPU), chame `premiere_session(action="estimate_cost")` (e `action="hardware_profile"` se ainda não checado na máquina).
   - Se `requiresUserApproval` for `true`, **PARE e peça autorização ao usuário**, informando motivo técnico, estimativa, modelo recomendado e alternativa econômica.
4. **Proteção de Timeline na Pasta `Backups`:**
   - Todo backup (`autoBackup: true` ou `premiere_backup(action="snapshot")`) vai para o bin **`Backups`** (`Nome__BACKUP_YYYYMMDD_HHMMSS`), mantendo a sequência original ativa. Em análises destrutivas sem pedido de aplicação imediata, rode primeiro com `dryRun: true`.
5. **Inspecione antes de mutar:** Antes de alterar parâmetros ou efeitos por nome, use `sequence_manage(action="inspect")` ou `clip_effects(action="inspect"|"list_available")`.
6. **Regra de Ouro no Smart Reframe:** Ao converter `16:9` para `9:16`, `1:1` ou `4:5`, garanta preenchimento total do quadro (zero barras pretas) via `ai_smart_reframe`.
7. **QC Técnico, Visual & Matemático Antes da Entrega (Obrigatório):**
   - **Cortes sem picotar palavras:** antes de aplicar cortes de silêncio cirúrgicos, valide a forma de onda em **ambas as bordas** do corte (`RMS < -54 dB` com 3–4 frames de descida + 3 frames de subida). Na dúvida ("se for cortar a palavra, não corta"), mantenha contínuo. Remova takes repetidos/erros antes dos silêncios.
   - **Bounding Box & Safe Zone de Logos/Letterings (`V2`):** SEMPRE meça dimensões reais (`width × height` / `bbox`) de logos PNG antes de definir escala; garanta `top >= 5%`, `left >= 5%`, `right <= 95%` e que **nenhum clipe `V2` ou `V4` ultrapasse o encerramento do clipe** (`endSec <= seqEndSec - 0.10`, ou `-0.33s` antes da Tela Final).
   - **Legendas Transparentes (`qtrle argb`):** valide que o `.mov` gerado tenha fundo transparente real (`alpha == 0` > 85%) antes de importar na timeline.
   - Após Smart Reframe, legendas animadas, logos/letterings ou cor (Lumetri), chame `ai_qc_and_publish(action="inspect_frames", contactSheet=true, drawSafeZones=true em 9:16)`.
   - Antes de exportar (`workArea: 0`), rode `ai_qc_and_publish(action="technical_qc")` e, após o render, audite os `.mp4` (`ffprobe` + `blackdetect` + `ebur128`).
8. **Nunca repita mutações às cegas:** Se uma mutação retornar `committed_unverified`, inspecione com `sequence_manage(action="inspect")` antes de tentar novamente.
9. **Economia Máxima de Tokens (Hydrogen Low Ready):**
   - Mantenha `sequence_manage(action="inspect", includeComponents=false)`.
   - Passe `transcriptPath` entre `ai_transcribe`, `ai_rough_cut`, `ai_viral`, `ai_stringout`, `ai_broll` e `ai_captions` em vez de trafegar arrays de `segments`/`words`.
   - Prefira chamadas *1-shot* (`ai_rough_cut`, `ai_smart_reframe(applyToSequence=true)`, `clip_motion(action="auto_zoom", mode="sequence_rhythmic")`, `ai_broll(applyToTimeline=true)`).
10. **Conhecimento Prévio & Aprendizado de Estilo (`ai_profile_and_style`):**
    - Consulte as Skills sob demanda (`common-recipes`, `editorial-standards`, `premiere-troubleshooting`, `rough-cut`, `smart-reframe`, `animated-captions`, `viral-clips`, `color-and-audio`, `project-and-motion`, `delivery-qc-and-brand`).
    - Consulte perfis salvos (`ai_profile_and_style(action="style_list")`) antes de editar; salve checkpoint (`style_save_checkpoint`) após edições automáticas e rode `style_learn_from_diff` ou `style_record_rule` após ajustes manuais do usuário.

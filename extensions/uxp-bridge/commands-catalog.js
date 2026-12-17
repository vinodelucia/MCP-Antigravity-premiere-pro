/* Auto-generated from config/commands-catalog.json via scripts/sync-command-catalog.mjs */
window.PPRO_COMMANDS_CATALOG = {
  "version": "3.1.0",
  "categories": [
    {
      "id": "system",
      "label": "Sistema & Custo"
    },
    {
      "id": "ai_prep",
      "label": "IA & Decupagem"
    },
    {
      "id": "social_viral",
      "label": "Reels, Viral & Legendas"
    },
    {
      "id": "timeline",
      "label": "Timeline & Cortes"
    },
    {
      "id": "effects_motion",
      "label": "Efeitos, Motion & MOGRTs"
    },
    {
      "id": "color_audio",
      "label": "Cor & Áudio"
    },
    {
      "id": "project_qc",
      "label": "Projeto, Kits & QC"
    }
  ],
  "commands": [
    {
      "tool": "premiere_status",
      "title": "Verificar Status da Ponte",
      "category": "system",
      "tier": "low",
      "summary": "Confirma a conexão UXP/CEP com o Premiere Pro, projeto/sequência ativa e saúde do Worker Python/FFmpeg.",
      "example": "Verifique o status do Premiere Pro e do Media Worker."
    },
    {
      "tool": "premiere_list_capabilities",
      "title": "Listar Capacidades Negociadas",
      "category": "system",
      "tier": "low",
      "summary": "Mostra todas as capacidades ativas negociadas entre a ponte UXP e o fallback CEP.",
      "example": "Liste quais capacidades estão disponíveis agora no Premiere."
    },
    {
      "tool": "premiere_snapshot_sequence",
      "title": "Criar Backup na Pasta Backups",
      "category": "system",
      "tier": "low",
      "summary": "Clona a sequência ativa com data/hora e move o backup para o bin 'Backups', mantendo a original ativa.",
      "example": "Crie um backup da sequência atual na pasta Backups antes de editar."
    },
    {
      "tool": "system_hardware_profile",
      "title": "Perfil de Hardware da Máquina",
      "category": "system",
      "tier": "low",
      "summary": "Detecta CPU, RAM, GPU NVIDIA/VRAM e encoders (NVENC/QSV/x264) recomendando os melhores parâmetros locais.",
      "example": "Verifique o perfil de hardware desta máquina para otimizar Whisper e Reframe."
    },
    {
      "tool": "estimate_job_cost",
      "title": "Estimar Custo e Modelo Ideal",
      "category": "system",
      "tier": "low",
      "summary": "Avalia complexidade editorial e tempo local antes de rodar tarefas pesadas, alertando se precisa subir o modelo.",
      "example": "Estime o custo e tempo para curar cortes virais neste vídeo de 40 minutos."
    },
    {
      "tool": "premiere_execute_batch",
      "title": "Executar Lote de Ações",
      "category": "system",
      "tier": "medium",
      "summary": "Executa várias chamadas no Premiere em sequência sob um único backup automático e suporte a dryRun.",
      "example": "Execute em lote: criar backup, mover playhead para 10s e adicionar marcador."
    },
    {
      "tool": "ai_preprocess_video",
      "title": "Auto-Briefing & Pré-Processamento",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Analisa metadados, loudness (LUFS), silêncios e amostra de assunto do vídeo, salvando cache para acelerar a edição.",
      "example": "Faça o auto-briefing completo deste vídeo e me diga o assunto e ajustes recomendados."
    },
    {
      "tool": "ai_transcribe_media",
      "title": "Transcrever Áudio (Whisper + Glossário)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Transcreve localmente (CUDA/CPU) aceitando glossário de termos/marcas via brandKitId/initialPrompt e salva .json e .srt em cache.",
      "example": "Transcreva este vídeo usando o brandKitId 'youtube-editorial' e o glossário 'EBITDA, LTV, CAC'."
    },
    {
      "tool": "ai_cut_by_phrase",
      "title": "Corte Exato por Frase (1-Shot)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Localiza a frase inicial e final próximas aos tempos aproximados e corta a timeline mantendo só esse trecho.",
      "example": "Deixe apenas o trecho de 12:58 ('a gente vai falar de capital') até 18:09 ('nossa empresa')."
    },
    {
      "tool": "ai_detect_silences",
      "title": "AutoSilence (Remover Pausas)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Detecta silêncios via FFmpeg com margem configurável e opcionalmente aplica os cortes com ripple na timeline.",
      "example": "Detecte pausas acima de 0.45s, mostre quantos segundos economiza e corte com backup."
    },
    {
      "tool": "ai_remove_fillers",
      "title": "AutoFiller + Micro-Crossfades",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Detecta vícios de fala ('ééé', 'hã', 'tipo', 'né') e corta com crossfade Constant Power de 3 frames sem cliques.",
      "example": "Remova os vícios de fala ('ééé', 'hã', 'tipo') da timeline com micro-crossfades."
    },
    {
      "tool": "ai_detect_bad_takes",
      "title": "AutoRepeat PRO (Erros & Retakes em 1 Clique)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Detecta 2–5+ takes repetidos, falas com 'peraí/de novo/errei' e gaguejos, corta mantendo só o último take limpo e salva checkpoint de estilo.",
      "example": "Remova todas as frases repetidas e erros de gravação desta timeline mantendo só o take final limpo."
    },
    {
      "tool": "ai_assemble_stringout",
      "title": "Stringout & Edição por Texto c/ Gancho",
      "category": "ai_prep",
      "tier": "scalable",
      "summary": "Monta sequência XML selecionando palavras-chave ou movendo um hookRange para a abertura e removendo excludeRanges (dryRun padrão).",
      "example": "Coloque o trecho de 04:12 a 04:18 como gancho na abertura, remova 07:00-08:20 e gere o XML."
    },
    {
      "tool": "ai_suggest_broll_slots",
      "title": "AutoB-Roll + AutoSFX (Local/Stock)",
      "category": "ai_prep",
      "tier": "medium",
      "summary": "Detecta janelas de B-Roll, busca em acervo local ou Pexels/Pixabay e insere em V2 com Cross Dissolve e SFX opcional na A3.",
      "example": "Busque B-Rolls para a fala e insira na trilha V2 com Cross Dissolve e SFX whoosh sutil na A3."
    },
    {
      "tool": "ai_smart_reframe",
      "title": "Smart Reframe & Split-Screen (9:16 / 1:1)",
      "category": "social_viral",
      "tier": "low",
      "summary": "Rastreia rosto/assunto ou cria Split-Screen automático para 2 pessoas em 9:16/4:5 sem barras pretas e injeta keyframes na sequência.",
      "example": "Converta a sequência 16:9 para Reels 9:16 com Smart Reframe automático (ou split-screen para 2 pessoas)."
    },
    {
      "tool": "ai_generate_animated_captions",
      "title": "Legendas Animadas Customizáveis",
      "category": "social_viral",
      "tier": "low",
      "summary": "Gera legendas (Hormozi, Karaoke, Box Bounce, Editorial, Cinema) com fonte, cores hex, margemV e Brand Kit em alpha .mov na V2.",
      "example": "Gere legendas hormozi_pop com destaque amarelo #FFE600 via brandKitId 'vsl-ads-performance'."
    },
    {
      "tool": "ai_find_viral_clips",
      "title": "Descobrir Cortes Virais",
      "category": "social_viral",
      "tier": "scalable",
      "summary": "Pontua e ranqueia janelas de 20–65s do vídeo longo por gancho de abertura, ritmo de fala e fechamento narrativo.",
      "example": "Encontre os 5 trechos com maior potencial viral neste vídeo longo."
    },
    {
      "tool": "ai_build_viral_package",
      "title": "Pacote Viral Completo (OpusClip)",
      "category": "social_viral",
      "tier": "scalable",
      "summary": "Fluxo em 2 fases: descobre ganchos (com checagem de custo) e monta os aprovados em 9:16 com Reframe, AutoZoom e LUFS.",
      "example": "Descubra os cortes virais e depois monte os 3 aprovados em sequências 9:16."
    },
    {
      "tool": "ai_inspect_frames",
      "title": "Inspeção Visual Multimodal (QC)",
      "category": "social_viral",
      "tier": "low",
      "summary": "Extrai frames em uma folha única (contactSheet) com guias de safe-zone para checar cor, enquadramento e legendas.",
      "example": "Extraia frames em 1s, 15s e 45s com safe-zone 9:16 para validar enquadramento e legenda."
    },
    {
      "tool": "sequence_inspect",
      "title": "Inspecionar Sequência Ativa",
      "category": "timeline",
      "tier": "low",
      "summary": "Lê resolução, FPS, playhead, trilhas com clipes, tempos, mediaPath e marcadores (modo compacto econômico).",
      "example": "Inspecione a sequência ativa para ver duração, trilhas e clipes."
    },
    {
      "tool": "sequence_create_or_clone",
      "title": "Criar ou Clonar Sequência",
      "category": "timeline",
      "tier": "low",
      "summary": "Cria nova sequência ou clona a existente já redimensionando para 1080x1920, 1080x1080 ou 1080x1350.",
      "example": "Clone a sequência ativa com o nome 'Corte_9x16' em 1080x1920."
    },
    {
      "tool": "timeline_edit_clips",
      "title": "Editar Clipes na Timeline",
      "category": "timeline",
      "tier": "low",
      "summary": "Executa cortes razor, ripple_delete, remove, trim, move, enable/disable, speed e batch_keep_ranges em lote.",
      "example": "Faça um corte razor em 15.5s e ajuste a velocidade do clipe 1 para 120%."
    },
    {
      "tool": "timeline_insert_media",
      "title": "Inserir Mídia na Timeline",
      "category": "timeline",
      "tier": "low",
      "summary": "Insere ou sobrescreve um arquivo ou item do projeto na trilha de vídeo/áudio e timestamp especificados.",
      "example": "Insira o B-Roll 'escritorio.mp4' na trilha V2 aos 24 segundos."
    },
    {
      "tool": "timeline_manage_markers",
      "title": "Gerenciar Marcadores",
      "category": "timeline",
      "tier": "low",
      "summary": "Lista, cria em lote ou limpa marcadores da sequência com título, comentários, duração e cor.",
      "example": "Crie marcadores vermelhos nos pontos 12s ('Gancho') e 48s ('CTA')."
    },
    {
      "tool": "timeline_set_playhead",
      "title": "Mover Agulha (Playhead)",
      "category": "timeline",
      "tier": "low",
      "summary": "Posiciona a agulha da timeline exatamente no segundo informado.",
      "example": "Mova o playhead para 01:30 (90 segundos)."
    },
    {
      "tool": "timeline_manage_tracks",
      "title": "Mutar / Travar Trilhas",
      "category": "timeline",
      "tier": "low",
      "summary": "Ativa/desativa mute ou cadeado (lock) em qualquer trilha de vídeo ou áudio da sequência.",
      "example": "Mute a trilha de áudio A2 e trave a trilha de vídeo V1."
    },
    {
      "tool": "timeline_auto_podcast",
      "title": "AutoPodcast Multicâmera",
      "category": "timeline",
      "tier": "medium",
      "summary": "Analisa múltiplas trilhas de microfones para alternar câmeras automaticamente conforme quem está falando.",
      "example": "Analise os 2 áudios dos microfones e corte a multicâmera com troca mínima de 2s."
    },
    {
      "tool": "timeline_generate_fcpxml",
      "title": "Gerar XML para Cortes Massivos",
      "category": "timeline",
      "tier": "low",
      "summary": "Gera um XML nativo do Premiere (xmeml v4) a partir de dezenas/centenas de trechos e importa direto no projeto.",
      "example": "Gere um XML com todos os trechos sem silêncio e importe no bin AI_Sequences."
    },
    {
      "tool": "effects_list_available",
      "title": "Listar Efeitos e Transições",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Lista todos os efeitos de vídeo/áudio e transições instalados nesta máquina do Premiere Pro.",
      "example": "Liste os efeitos de áudio e vídeo disponíveis no meu Premiere."
    },
    {
      "tool": "clip_effects_manage",
      "title": "Inspecionar ou Adicionar Efeitos",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Lê os parâmetros detalhados de um clipe específico ou adiciona qualquer efeito nativo/instalado nele.",
      "example": "Inspecione os efeitos do primeiro clipe de V1 ou adicione Gaussian Blur nele."
    },
    {
      "tool": "clip_parameters_and_keyframes",
      "title": "Ajustar Parâmetros & Keyframes",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Altera valores estáticos ou anima propriedades (Scale, Position, Opacity, etc.) com interpolação bezier/ease/hold.",
      "example": "Anime a Opacity do clipe 0 de V1 de 0% para 100% entre 0s e 0.5s com ease_out."
    },
    {
      "tool": "timeline_apply_transitions",
      "title": "Aplicar Transições",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Aplica transições de vídeo ou áudio (ex.: Cross Dissolve, Constant Power) no início ou fim de um clipe.",
      "example": "Aplique Cross Dissolve de 12 frames no final do clipe 0 em V1."
    },
    {
      "tool": "clip_auto_zoom",
      "title": "AutoZoom Rítmico + AutoSFX (A3)",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Aplica zoom suave (single) ou dinamiza toda a timeline talking-head (sequence_rhythmic) com SFX whoosh/pop opcional na A3.",
      "example": "Aplique AutoZoom rítmico a cada 6s na sequência inteira com SFX whoosh sutil (-18 dB) na trilha A3."
    },
    {
      "tool": "mogrt_manage",
      "title": "Importar & Editar MOGRTs",
      "category": "effects_motion",
      "tier": "low",
      "summary": "Importa templates .mogrt para a timeline e altera textos, cores ou controles expostos no Essential Graphics.",
      "example": "Importe o arquivo titulo.mogrt em V2 aos 2s e mude o texto para 'Capital de Giro'."
    },
    {
      "tool": "color_lumetri_manage",
      "title": "Cor, Lumetri & Auto-Color Match",
      "category": "color_audio",
      "tier": "low",
      "summary": "Ajusta Lumetri Color (exposição, contraste, sombras, LUT) ou executa action='auto_match' para igualar a cor entre duas câmeras/clipes.",
      "example": "Faça Auto-Color Match no clipe 1 tomando o clipe 0 de V1 como referência visual."
    },
    {
      "tool": "audio_mix_manage",
      "title": "Mixagem & Ducking Automático",
      "category": "color_audio",
      "tier": "low",
      "summary": "Ajusta o ganho de áudio em dB ou cria keyframes de ducking automático na música durante as falas.",
      "example": "Baixe a música da trilha A2 para -16 dB automaticamente nos trechos de fala."
    },
    {
      "tool": "audio_analyze_loudness",
      "title": "Medir & Normalizar LUFS",
      "category": "color_audio",
      "tier": "low",
      "summary": "Mede Integrated LUFS, LRA e True Peak (EBU R128) via FFmpeg e opcionalmente normaliza o ganho no Premiere.",
      "example": "Analise o loudness desta mídia e ajuste o clipe de áudio para -14 LUFS."
    },
    {
      "tool": "media_beat_and_scene_detect",
      "title": "Detectar Batidas (BPM) & Cenas",
      "category": "color_audio",
      "tier": "low",
      "summary": "Detecta BPM/batidas musicais e cortes de cena visuais, podendo criar marcadores automáticos na timeline.",
      "example": "Detecte as batidas da música em A2 e marque os beats na timeline."
    },
    {
      "tool": "audio_sync_multicam",
      "title": "AutoSync Multicâmera por Áudio",
      "category": "color_audio",
      "tier": "low",
      "summary": "Sincroniza 2 ou mais arquivos de câmera/gravador via correlação FFT de waveform, calculando o deslocamento exato.",
      "example": "Calcule o offset de sincronização entre camera_a.mp4 e audio_zoom.wav."
    },
    {
      "tool": "audio_voice_polish",
      "title": "Voice Polish (Limpeza de Voz)",
      "category": "color_audio",
      "tier": "low",
      "summary": "Aplica cadeia nativa de tratamento vocal (DeNoise / EQ / Dynamics), ganho em dB e micro-crossfades.",
      "example": "Aplique Voice Polish no áudio principal de A1 com micro-crossfades."
    },
    {
      "tool": "project_inspect",
      "title": "Inspecionar Projeto & Bins",
      "category": "project_qc",
      "tier": "low",
      "summary": "Lista nome do projeto, todas as sequências, árvore de pastas (bins), mídias e status de proxies.",
      "example": "Inspecione a estrutura de bins e sequências do projeto atual."
    },
    {
      "tool": "project_find_items",
      "title": "Buscar Itens no Projeto",
      "category": "project_qc",
      "tier": "low",
      "summary": "Pesquisa clipes, sequências ou pastas no painel Projeto por nome ou caminho de arquivo.",
      "example": "Encontre no projeto todos os arquivos com 'entrevista' no nome."
    },
    {
      "tool": "project_organize_bins",
      "title": "Organizar Estrutura de Bins",
      "category": "project_qc",
      "tier": "low",
      "summary": "Cria hierarquias padronizadas de pastas no projeto (ex.: 01_RAW, 02_AUDIO, Backups, 99_EXPORTS).",
      "example": "Crie os bins padrão: 01_RAW, 02_AUDIO, 03_BROLL, Backups e 99_EXPORTS."
    },
    {
      "tool": "project_import_media",
      "title": "Importar Mídias para o Projeto",
      "category": "project_qc",
      "tier": "low",
      "summary": "Importa arquivos de vídeo, áudio, imagem ou sequências numeradas para dentro de um bin específico.",
      "example": "Importe os arquivos da pasta C:/Videos/BRoll para o bin 03_BROLL."
    },
    {
      "tool": "project_manage_assets",
      "title": "Gerenciar Rótulos, Nomes & Proxies",
      "category": "project_qc",
      "tier": "low",
      "summary": "Renomeia itens do projeto, aplica cor de label, move para bins ou vincula arquivos proxy.",
      "example": "Mova o clipe 'CamA.mp4' para o bin 01_RAW e mude a cor do label."
    },
    {
      "tool": "project_export",
      "title": "Exportar / Fila Media Encoder",
      "category": "project_qc",
      "tier": "low",
      "summary": "Exporta a sequência diretamente pelo Premiere ou envia em lote para a fila do Adobe Media Encoder.",
      "example": "Envie a sequência ativa para a fila do Media Encoder usando o preset H.264."
    },
    {
      "tool": "ai_technical_qc",
      "title": "QC Técnico Pré-Entrega",
      "category": "project_qc",
      "tier": "low",
      "summary": "Audita gaps, flash frames, clipes desativados, trilhas mutadas, black frames e True Peak / LUFS antes de exportar.",
      "example": "Rode o QC técnico completo nesta sequência antes de exportar."
    },
    {
      "tool": "ai_build_publish_package",
      "title": "Pacote de Publicação (Thumb + Capítulos)",
      "category": "project_qc",
      "tier": "low",
      "summary": "Seleciona os melhores frames de Thumbnail (nitidez + rosto), cria capítulos YouTube + marcadores, títulos, hashtags e ENTREGA.md.",
      "example": "Gere o pacote de publicação com 3 opções de thumbnail, marcadores de capítulos e arquivo ENTREGA.md."
    },
    {
      "tool": "ai_style_learn",
      "title": "Aprender Meu Estilo (DNA + Diff)",
      "category": "project_qc",
      "tier": "low",
      "summary": "Extrai seu DNA de edição de sequências prontas, aprende com seus ajustes manuais pós-IA (diff), salva regras e sincroniza no Brand Kit.",
      "example": "Analise meu estilo nesta sequência pronta e salve no perfil 'meu-estilo-reels' (ou aprenda com meus ajustes manuais)."
    },
    {
      "tool": "macro_manage",
      "title": "Gerenciar Macros Reutilizáveis",
      "category": "project_qc",
      "tier": "low",
      "summary": "Lista, cria ou apaga macros JSON com sequências de comandos recorrentes do seu fluxo diário.",
      "example": "Liste todas as macros disponíveis neste computador."
    },
    {
      "tool": "macro_run",
      "title": "Executar Macro Salva",
      "category": "project_qc",
      "tier": "low",
      "summary": "Executa passo a passo uma macro salva ou embutida (com suporte a preview dryRun).",
      "example": "Execute a macro 'youtube-talking-head-prep' neste projeto."
    },
    {
      "tool": "brand_kit_manage",
      "title": "Gerenciar Brand Kits Portáveis",
      "category": "project_qc",
      "tier": "low",
      "summary": "Lista, salva ou aplica Brand Kits (bins, estilo de legenda, formato, LUFS e Lumetri) prontos para Git.",
      "example": "Liste os Brand Kits disponíveis e aplique a estrutura de bins do 'default-reels-br'."
    }
  ],
  "workflows": [
    {
      "id": "wf-autobriefing",
      "title": "1. Auto-Briefing Inicial",
      "badge": "Econômico",
      "description": "Checa conexão, analisa resolução/FPS/LUFS/silêncios e resume o tema do vídeo deixando tudo em cache.",
      "prompt": "Verifique o status do Premiere e faça o auto-briefing completo do vídeo/sequência ativa."
    },
    {
      "id": "wf-phrase-cut",
      "title": "2. Corte Exato por Frase",
      "badge": "1-Shot",
      "description": "Encontra a fala inicial e final ao redor dos tempos aproximados, cria backup na pasta Backups e recorta.",
      "prompt": "Crie backup na pasta Backups e deixe apenas o trecho de 12:58 ('frase inicial') até 18:09 ('frase final')."
    },
    {
      "id": "wf-autocut-clean",
      "title": "3. Limpeza AutoCut Completa",
      "badge": "AutoSilence + AutoFiller",
      "description": "Remove pausas de silêncio e vícios de fala ('ééé', 'hã', 'tipo') aplicando micro-crossfades sem estalos.",
      "prompt": "Transcreva o vídeo, remova pausas acima de 0.45s e vícios de fala com micro-crossfades na pasta Backups."
    },
    {
      "id": "wf-reels-captions",
      "title": "4. Reels 9:16 + Legendas Animadas",
      "badge": "Zero Barras Pretas",
      "description": "Clona em 1080x1920, aplica Smart Reframe facial, gera legenda Hormozi alpha e valida com Safe-Zone.",
      "prompt": "Converta esta sequência para 9:16 com Smart Reframe sem barras pretas, adicione legenda hormozi_pop e faça o QC visual."
    },
    {
      "id": "wf-opus-viral",
      "title": "5. Pacote Viral (Estilo OpusClip)",
      "badge": "Aprovação Prévia",
      "description": "Analisa custo/modelo, ranqueia os melhores ganchos do vídeo longo e monta os aprovados em 9:16 + LUFS.",
      "prompt": "Estime o custo e descubra os 5 melhores cortes virais deste vídeo para escolhermos quais montar em 9:16."
    },
    {
      "id": "wf-qc-export",
      "title": "6. QC Técnico & Entrega",
      "badge": "Pré-Export",
      "description": "Audita gaps, flash frames, quadros pretos, True Peak e LUFS -14 antes de enviar para o Media Encoder.",
      "prompt": "Normalize o áudio para -14 LUFS, rode o QC técnico completo e se estiver limpo mande para o Media Encoder."
    },
    {
      "id": "wf-talking-head-polish",
      "title": "7. Ritmo Talking-Head (AutoZoom + AutoB-Roll)",
      "badge": "Retenção",
      "description": "Aplica AutoZoom rítmico na sequência inteira alinhado às falas e preenche janelas visuais com B-Roll na trilha V2.",
      "prompt": "Aplique AutoZoom rítmico na sequência ativa e insira B-Rolls do acervo local/stock na trilha V2 nos melhores momentos."
    },
    {
      "id": "wf-splitscreen-podcast",
      "title": "8. Podcast Split-Screen 2 Pessoas (9:16)",
      "badge": "Dual Face",
      "description": "Converte entrevista horizontal de 2 falantes para vertical 9:16 topo/base automático sem barras pretas e valida safe-zones.",
      "prompt": "Converta esta conversa de 2 pessoas para 9:16 em Split-Screen topo/base sem barras pretas e faça o QC visual."
    },
    {
      "id": "wf-publish-package",
      "title": "9. Pacote Final (Thumbnails + Capítulos + Color Match)",
      "badge": "Entrega PRO",
      "description": "Iguala a cor entre câmeras, valida LUFS/QC e gera thumbnails, marcadores de capítulos YouTube e relatório ENTREGA.md.",
      "prompt": "Iguale a cor das câmeras com Color Match, rode o QC técnico e gere o pacote de publicação com thumbnails e capítulos."
    },
    {
      "id": "wf-style-learn",
      "title": "10. Aprender Meu Estilo (Style DNA + Diff)",
      "badge": "Auto-Aprendizado",
      "description": "Engenharia reversa de edições prontas e comparação pós-revisão para ensinar o MCP a cortar, dar zoom e mixar igual a você.",
      "prompt": "Extraia o DNA do meu estilo nesta sequência finalizada ou compare meus ajustes manuais com o último checkpoint salvo."
    }
  ]
};

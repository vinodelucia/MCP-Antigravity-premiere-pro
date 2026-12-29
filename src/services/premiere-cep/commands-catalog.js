/* Auto-generated from src/frontend/panel/commands-catalog.json via infra/scripts/sync-panel-assets.mjs */
window.PPRO_COMMANDS_CATALOG = {
  "version": "4.0.0",
  "categories": [
    {
      "id": "system",
      "label": "Sistema, Backups & Macros"
    },
    {
      "id": "project_qc",
      "label": "Projeto, Kits, Estilo & QC"
    },
    {
      "id": "timeline",
      "label": "Timeline & Cortes"
    },
    {
      "id": "effects_motion",
      "label": "Efeitos, Motion, Cor & Áudio"
    },
    {
      "id": "ai_prep",
      "label": "IA & Decupagem"
    },
    {
      "id": "social_viral",
      "label": "Reels, Viral & Legendas"
    }
  ],
  "commands": [
    {
      "tool": "premiere_session",
      "title": "Status, Capacidades, Hardware & Custo",
      "category": "system",
      "tier": "low",
      "summary": "Central de diagnóstico: action='status' (ponte UXP/CEP + Premiere + Worker Python), 'capabilities', 'hardware_profile' (CPU/GPU/NVENC) e 'estimate_cost' (aviso de escalonamento de modelo).",
      "example": "Verifique o status do Premiere Pro, o hardware desta máquina ou estime o custo de curadoria viral."
    },
    {
      "tool": "premiere_backup",
      "title": "Backups na Pasta 'Backups' (Criar/Listar/Restaurar)",
      "category": "system",
      "tier": "low",
      "summary": "action='snapshot' clona a sequência ativa no bin Backups mantendo a original ativa; 'list' lista backups disponíveis; 'restore' abre ou clona-e-abre um backup.",
      "example": "Crie um backup da sequência atual na pasta Backups (ou liste e restaure o backup mais recente)."
    },
    {
      "tool": "premiere_batch",
      "title": "Executar Lote de Ações (1 Backup)",
      "category": "system",
      "tier": "medium",
      "summary": "Executa múltiplas chamadas RPC no Premiere em sequência sob um único backup automático na pasta Backups e suporte a dryRun.",
      "example": "Execute em lote: criar backup, mover playhead para 10s e adicionar marcador 'Gancho'."
    },
    {
      "tool": "premiere_macro",
      "title": "Macros Reutilizáveis (Listar/Salvar/Rodar)",
      "category": "system",
      "tier": "low",
      "summary": "action='list', 'save', 'delete' ou 'run' para executar rotinas multi-etapa do dia a dia (ex.: youtube-talking-head-prep, reels-9x16-pipeline).",
      "example": "Liste as macros disponíveis e execute 'youtube-talking-head-prep' com preview dryRun."
    },
    {
      "tool": "project_inspect",
      "title": "Inspecionar Projeto & Buscar Itens",
      "category": "project_qc",
      "tier": "low",
      "summary": "action='tree' lista sequências, árvore de bins, mídias e proxies; action='find' pesquisa arquivos, clipes ou sequências por nome/caminho.",
      "example": "Inspecione a árvore de bins do projeto ou encontre todos os arquivos com 'entrevista' no nome."
    },
    {
      "tool": "project_assets",
      "title": "Bins, Importação, Rótulos & Proxies",
      "category": "project_qc",
      "tier": "low",
      "summary": "action='organize_bins', 'import_media', 'set_label', 'rename', 'attach_proxy' ou 'move_to_bin' no painel Projeto.",
      "example": "Crie os bins padrão (01_RAW, 02_AUDIO, 03_BROLL, Backups, 99_EXPORTS) e importe os arquivos da pasta."
    },
    {
      "tool": "project_export",
      "title": "Exportar / Fila Media Encoder",
      "category": "project_qc",
      "tier": "low",
      "summary": "Exporta a sequência ativa diretamente (mode='direct') ou envia em lote para a fila do Adobe Media Encoder (mode='ame').",
      "example": "Envie a sequência ativa para a fila do Media Encoder usando o preset H.264."
    },
    {
      "tool": "sequence_manage",
      "title": "Inspecionar, Criar, Clonar ou Snapshot de Estilo",
      "category": "timeline",
      "tier": "low",
      "summary": "action='inspect' (compacto), 'create', 'clone' (com redimensionamento 9:16, 1:1, 4:5) ou 'style_snapshot' para capturar o DNA da timeline.",
      "example": "Inspecione a sequência ativa ou clone-a em 1080x1920 chamada 'Reels_9x16'."
    },
    {
      "tool": "timeline_edit",
      "title": "Editar Clipes & Inserir Mídia na Timeline",
      "category": "timeline",
      "tier": "low",
      "summary": "mode='edit_clips' (razor, ripple_delete, remove, trim, move, enable, speed, batch_keep_ranges protegendo trilhas travadas) ou mode='insert_media' em V/A.",
      "example": "Faça um corte razor em 15.5s, ajuste a velocidade para 120% ou insira 'broll.mp4' na trilha V2 aos 24s."
    },
    {
      "tool": "timeline_utility",
      "title": "Playhead, Trilhas (Mute/Lock) & Marcadores",
      "category": "timeline",
      "tier": "low",
      "summary": "action='set_playhead', 'manage_tracks' (mute/lock em V/A), 'markers_list', 'markers_create' (em lote) e 'markers_clear'.",
      "example": "Mova o playhead para 01:30, trave a trilha A2 e crie marcadores de gancho e CTA."
    },
    {
      "tool": "timeline_fcpxml",
      "title": "Gerar XML para Cortes Massivos (xmeml v4)",
      "category": "timeline",
      "tier": "low",
      "summary": "Gera XML nativo do Premiere a partir de dezenas/centenas de keepRanges (muito mais rápido que cortes manuais) e importa no projeto.",
      "example": "Gere um XML xmeml v4 com todos os trechos limpos e importe no bin AI_Sequences."
    },
    {
      "tool": "timeline_auto_podcast",
      "title": "AutoPodcast Multicâmera",
      "category": "timeline",
      "tier": "medium",
      "summary": "Analisa múltiplas faixas de microfones para alternar câmeras automaticamente conforme quem está falando, respeitando minShotSec.",
      "example": "Analise os 2 áudios dos microfones e corte a multicâmera com troca mínima de 2 segundos."
    },
    {
      "tool": "clip_effects",
      "title": "Efeitos, Transições & Templates MOGRT",
      "category": "effects_motion",
      "tier": "low",
      "summary": "action='list_available', 'inspect', 'add', 'apply_transition' (Cross Dissolve, Constant Power, FilmImpact) e 'mogrt_import' / 'mogrt_update'.",
      "example": "Liste efeitos disponíveis, aplique Cross Dissolve de 12 frames ou importe um .mogrt alterando o texto."
    },
    {
      "tool": "clip_motion",
      "title": "Keyframes & AutoZoom Rítmico (+ AutoSFX A3)",
      "category": "effects_motion",
      "tier": "low",
      "summary": "action='parameters_keyframes' anima Scale/Position/Opacity com curvas ease; action='auto_zoom' aplica zoom talking-head (single ou sequence_rhythmic) com SFX opcional na A3.",
      "example": "Aplique AutoZoom rítmico a cada 6s na sequência inteira com SFX whoosh sutil (-18 dB) na trilha A3."
    },
    {
      "tool": "color_lumetri",
      "title": "Lumetri Color & Auto-Color Match",
      "category": "effects_motion",
      "tier": "low",
      "summary": "action='apply' ajusta exposição, contraste, sombras, temperatura, saturação e LUT; action='auto_match' iguala a cor entre duas câmeras via LAB/HSV.",
      "example": "Faça Auto-Color Match no clipe 1 tomando o clipe 0 de V1 como referência visual."
    },
    {
      "tool": "audio_mix",
      "title": "Mix/Ducking, LUFS, Voice Polish & AutoSync",
      "category": "effects_motion",
      "tier": "low",
      "summary": "action='mix_duck' (ganho/ducking), 'analyze_loudness' (EBU R128 + normalização), 'voice_polish' (DeNoise/EQ/Dynamics + micro-crossfades) e 'sync_multicam' (FFT).",
      "example": "Normalize o áudio principal para -14 LUFS, aplique Voice Polish e faça ducking da música em A2 para -16 dB."
    },
    {
      "tool": "media_analyze",
      "title": "Auto-Briefing (Preprocess) & Batidas/Cenas",
      "category": "ai_prep",
      "tier": "low",
      "summary": "action='preprocess' entrega resumo técnico, LUFS, silêncios em cache e assunto do vídeo; action='beats_and_scenes' detecta BPM e cortes de cena marcando a timeline.",
      "example": "Faça o auto-briefing completo deste vídeo (ou detecte batidas BPM da música em A2 e marque na timeline)."
    },
    {
      "tool": "ai_transcribe",
      "title": "Transcrever Áudio (Whisper CUDA + Glossário)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "Transcreve localmente (CUDA/CPU) usando glossário do Brand Kit / initialPrompt e salva transcriptPath (.json) e .srt em disco com retorno compacto.",
      "example": "Transcreva este vídeo usando o brandKitId 'youtube-editorial' e glossário 'EBITDA, LTV, CAC'."
    },
    {
      "tool": "ai_rough_cut",
      "title": "Decupagem 1-Shot (Frase, Silêncio, Filler & AutoRepeat PRO)",
      "category": "ai_prep",
      "tier": "low",
      "summary": "action='cut_by_phrase' (corte exato por fala), 'detect_silences' (AutoSilence), 'remove_fillers' (vícios c/ micro-crossfades) e 'detect_bad_takes' (AutoRepeat PRO 2-5+ takes + Style Checkpoint).",
      "example": "Remova todas as frases repetidas e erros de gravação (AutoRepeat PRO) mantendo apenas o take final limpo."
    },
    {
      "tool": "ai_stringout",
      "title": "Stringout & Edição por Texto c/ Gancho",
      "category": "ai_prep",
      "tier": "scalable",
      "summary": "Monta sequência XML selecionando trechos por palavras-chave, puxando um hookRange para a abertura e removendo excludeRanges (dryRun por padrão).",
      "example": "Coloque o trecho de 04:12 a 04:18 como gancho na abertura, remova 07:00-08:20 e gere o XML."
    },
    {
      "tool": "ai_broll",
      "title": "AutoB-Roll + AutoSFX (Acervo Local / Pexels / Pixabay)",
      "category": "ai_prep",
      "tier": "medium",
      "summary": "Detecta janelas visuais pela transcrição, casa com pastas locais ou Pexels/Pixabay e insere em V2 com scale-to-fill, Cross Dissolve e SFX opcional na A3.",
      "example": "Busque B-Rolls para a fala e insira na trilha V2 com Cross Dissolve e SFX whoosh sutil na A3."
    },
    {
      "tool": "ai_smart_reframe",
      "title": "Smart Reframe & Split-Screen 2 Pessoas (9:16 / 1:1 / 4:5)",
      "category": "social_viral",
      "tier": "low",
      "summary": "Rastreia rosto (YuNet) ou cria Split-Screen topo/base para 2 pessoas com preenchimento total (zero barras pretas) e aplica keyframes em toda a sequência.",
      "example": "Converta a sequência 16:9 para Reels 9:16 com Smart Reframe automático (ou Split-Screen 2 pessoas)."
    },
    {
      "tool": "ai_captions",
      "title": "Legendas Animadas Customizáveis (Alpha .mov)",
      "category": "social_viral",
      "tier": "low",
      "summary": "Gera legendas (Hormozi Pop, Karaoke, Box Bounce, Editorial, Cinema) com fonte, cores hex, marginV e Brand Kit em overlay transparente na trilha V2+.",
      "example": "Gere legendas hormozi_pop com destaque #FF9D2E usando o brandKitId 'high-retention-ads'."
    },
    {
      "tool": "ai_viral",
      "title": "Cortes Virais & Pacote OpusClip (Descobrir/Montar)",
      "category": "social_viral",
      "tier": "scalable",
      "summary": "action='find_clips' pontua janelas de 20-65s; 'discover_package' inclui checagem de custo; 'assemble_package' monta os aprovados em 9:16 + Reframe + AutoZoom + LUFS.",
      "example": "Descubra os 5 trechos mais virais deste vídeo longo e monte os 3 aprovados em sequências 9:16."
    },
    {
      "tool": "ai_qc_and_publish",
      "title": "Inspeção Visual, QC Técnico & Pacote de Publicação",
      "category": "project_qc",
      "tier": "low",
      "summary": "action='inspect_frames' (contactSheet + safe-zones), 'technical_qc' (gaps, flash frames, quadros pretos, True Peak/LUFS) e 'publish_package' (thumbnails, capítulos YouTube + ENTREGA.md).",
      "example": "Rode o QC técnico completo, valide frames com safe-zone 9:16 e gere o pacote de publicação."
    },
    {
      "tool": "ai_profile_and_style",
      "title": "Brand Kits Portáveis & Aprendizado de Estilo (DNA + Diff)",
      "category": "project_qc",
      "tier": "low",
      "summary": "Gerencia Brand Kits (kit_list/get/save/delete/apply_bins) e o motor de aprendizado do seu estilo (style_extract_dna, save_checkpoint, learn_from_diff, record_rule, apply_to_kit).",
      "example": "Liste meus perfis de estilo (como 'high-retention-ads-style') ou compare meus ajustes manuais com o último checkpoint."
    }
  ],
  "workflows": [
    {
      "id": "wf-autobriefing",
      "title": "1. Auto-Briefing Inicial",
      "badge": "Econômico",
      "description": "Checa conexão (premiere_session), analisa resolução/FPS/LUFS/silêncios (media_analyze) e resume o tema deixando tudo em cache.",
      "prompt": "Verifique o status do Premiere (premiere_session) e faça o auto-briefing completo do vídeo/sequência ativa."
    },
    {
      "id": "wf-phrase-cut",
      "title": "2. Corte Exato por Frase",
      "badge": "1-Shot",
      "description": "Encontra fala inicial e final ao redor dos tempos aproximados, cria backup na pasta Backups e recorta via ai_rough_cut.",
      "prompt": "Crie backup na pasta Backups e deixe apenas o trecho de 12:58 ('frase inicial') até 18:09 ('frase final')."
    },
    {
      "id": "wf-autocut-clean",
      "title": "3. Limpeza AutoCut Completa",
      "badge": "AutoRepeat + AutoSilence",
      "description": "Remove erros/retakes (AutoRepeat PRO), pausas e vícios de fala aplicando micro-crossfades sem cliques e salvando checkpoint.",
      "prompt": "Transcreva o vídeo, remova takes repetidos (AutoRepeat PRO), pausas acima de 0.45s e vícios de fala com micro-crossfades na pasta Backups."
    },
    {
      "id": "wf-reels-captions",
      "title": "4. Reels 9:16 + Legendas Animadas",
      "badge": "Zero Barras Pretas",
      "description": "Aplica Smart Reframe facial sem barras pretas, gera legenda animada alpha com Brand Kit e valida com Safe-Zone.",
      "prompt": "Converta esta sequência para 9:16 com Smart Reframe sem barras pretas, adicione legenda hormozi_pop e faça o QC visual com safe-zone."
    },
    {
      "id": "wf-opus-viral",
      "title": "5. Pacote Viral (Estilo OpusClip)",
      "badge": "Aprovação Prévia",
      "description": "Estima custo/modelo, ranqueia os melhores ganchos do vídeo longo e monta os aprovados em 9:16 + AutoZoom + LUFS via ai_viral.",
      "prompt": "Estime o custo e descubra os 5 melhores cortes virais deste vídeo para escolhermos quais montar em 9:16."
    },
    {
      "id": "wf-qc-export",
      "title": "6. QC Técnico & Entrega",
      "badge": "Pré-Export",
      "description": "Normaliza LUFS -14, audita gaps/flash frames/black frames/True Peak (ai_qc_and_publish) e envia para o Media Encoder.",
      "prompt": "Normalize o áudio para -14 LUFS, rode o QC técnico completo e se estiver limpo mande para o Media Encoder."
    },
    {
      "id": "wf-talking-head-polish",
      "title": "7. Ritmo Talking-Head (AutoZoom + AutoB-Roll)",
      "badge": "Retenção",
      "description": "Aplica AutoZoom rítmico na sequência inteira alinhado às falas e preenche janelas visuais com B-Roll em V2 + SFX em A3.",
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
      "description": "Iguala cor entre câmeras (color_lumetri), valida QC e gera thumbnails, marcadores de capítulos YouTube e ENTREGA.md.",
      "prompt": "Iguale a cor das câmeras com Color Match, rode o QC técnico e gere o pacote de publicação com thumbnails e capítulos."
    },
    {
      "id": "wf-style-learn",
      "title": "10. Aprender Meu Estilo (Style DNA + Diff)",
      "badge": "Auto-Aprendizado",
      "description": "Extrai DNA de edições prontas e compara ajustes manuais pós-IA para evoluir seu perfil (ex.: high-retention-ads-style).",
      "prompt": "Analise meus ajustes manuais frente ao último checkpoint e atualize meu perfil de estilo."
    }
  ]
};

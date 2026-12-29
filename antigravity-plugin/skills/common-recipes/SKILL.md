---
name: common-recipes
description: Conhecimento prévio e receitas prontas para as operações mais usadas no Premiere Pro (AutoZoom rítmico, AutoB-Roll local/Pexels/Pixabay, AutoResize Split-Screen 2 pessoas, AutoChapters, AutoProfanity, AutoSilence com música protegida, AutoRepeat 1-clique e AutoPodcast completo).
---

# Receitas Prontas — Operações Mais Utilizadas (Playbook v2.5)

Consulte este playbook antes de improvisar cadeias de ferramentas. Prefira sempre `transcriptPath` / `preprocessPath` (economia máxima de tokens) e crie backup automático na pasta `Backups` em operações destrutivas.

---

## 1. AutoZoom Dinâmico em Talking-Head (`clip_motion(action="auto_zoom")` em Lote)
Quando o usuário pedir zoom dinâmico na sequência inteira (para manter retenção em aulas, VSLs, YouTube ou Reels):
- **Tool:** `clip_motion(action="auto_zoom")` com `mode: "sequence_rhythmic"`
- **Padrões disponíveis:**
  - `punch_in_out` (padrão): zoom suave (`100% -> 115% -> 100%` ou `boostPct: 14`) com easing a cada `intervalSec` (ex.: `8s`). Se houver `transcriptPath`, alinha o início do zoom aos começos de frase!
  - `alternating_cuts`: estilo jump-cut punch-in (`100% / 115%` alternado entre clipes já cortados, ou keyframes `hold` em clipe único).
  - `slow_push`: movimento lento contínuo (*Ken Burns* sutil) ao longo de cada clipe.
- **Dica de segurança:** mantenha `preserveClipScale: true` (padrão) para que clipes já reenquadrados em `9:16` (ex.: 177.78%) recebam o zoom proporcional em cima da escala atual sem perder preenchimento.

---

## 2. AutoB-Roll Completo (Planejamento + Biblioteca Local / Pexels / Pixabay + V2)
Quando o usuário pedir inserção automática de B-Rolls sobre a fala:
- **Tool:** `ai_broll`
- **Passo 1 (Preview barato):** rode com `applyToTimeline: false`, passando `transcriptPath` (ou `filePath`), `localLibraryDirs` (ex.: pasta de acervo do projeto) e `stockProvider: "auto"`.
  - O worker limpa stopwords PT-BR/EN, busca primeiro na biblioteca local (`localLibraryDirs` / `PREMIERE_STUDIO_BROLL_DIR`) e, se não achar, consulta `PEXELS_API_KEY` / `PIXABAY_API_KEY` cacheando o MP4 em `broll_cache/`.
- **Passo 2 (Aplicação na Timeline):** com aprovação do usuário (ou execução direta pedida), chame `ai_broll` com `applyToTimeline: true`, `videoTrackIndex: 1` (V2), `scaleToFill: true`, `crossDissolveFrames: 6`, `autoBackup: true`.
  - **Proteção automática:** o Premiere trava temporariamente as trilhas de áudio antes de inserir o B-Roll na V2 para **nunca sobrescrever o áudio do falante em A1** e depois restaura os cadeados originais.

---

## 3. AutoResize Multi-Formato & Split-Screen 2 Pessoas (`ai_smart_reframe`)
Quando o usuário converter `16:9` para `9:16`, `1:1` ou `4:5`:
- **Tool:** `ai_smart_reframe` com `targetAspect` (`9:16`, `1:1`, `4:5`), `layout: "auto"` (ou `"single"` / `"split_screen"`), `applyToSequence: true` e `applyToAllClips: true`.
- **Detecção automática de Podcast / Entrevista (2 pessoas):** em `9:16` ou `4:5`, se o detector facial YuNet identificar 2 rostos bem separados em `>= 35%` dos frames (ou quando `layout: "split_screen"` for pedido explicitamente), o sistema:
  1. Clona e redimensiona a sequência alvo;
  2. Posiciona o falante da esquerda no painel **superior (`V1`, `y = 25%`)** com preenchimento total (zero barras pretas);
  3. Duplica a imagem em **`V2` (`y = 75%`)** para o falante da direita com recorte automático de metade (`Crop`) e áudio protegido.
- **QC Visual obrigatório:** após o reframe, valide com `ai_qc_and_publish(action="inspect_frames", contactSheet=true, drawSafeZones=true)`.

---

## 4. AutoSilence Preservando Música de Fundo (Trilhas Protegidas)
Quando houver música/ambience em `A2` ou `A3` e o usuário quiser cortar apenas os silêncios da voz (`A1`):
1. `timeline_utility(action="manage_tracks", trackType="audio", trackIndex=1, locked=true)` (trave `A2` — e `A3` se houver SFX — antes do corte!).
2. `ai_rough_cut(action="detect_silences", filePath=..., preprocessPath=..., applyToTimeline=true, autoBackup=true)` -> o `batch_keep_ranges` pula automaticamente todas as trilhas travadas, mantendo a música contínua sem picotes.
3. Destrave `A2` (`locked=false`) e, se necessário, aplique ducking automático na música via `audio_mix(action="mix_duck", trackIndex=1, duckingRanges=...)`.

---

## 5. AutoChapters (Capítulos YouTube + Marcadores na Timeline)
Quando o usuário pedir capítulos para YouTube/aula:
1. Leia `transcriptPath` (ou execute `ai_transcribe` com `includeSegments=true` apenas se necessário — preferir resumir via segmentos do arquivo JSON).
2. Agrupe mudanças naturais de tópico (ex.: cada 2–5 min ou trocas claras de assunto) começando em `00:00`.
3. Chame `timeline_utility(action="markers_create"|"markers_list"|"markers_clear")(action="create", markers=[{ timeSec, name, comments, colorIndex }])` para marcar os capítulos na timeline do Premiere.
4. Entregue ao usuário a lista formatada pronta para colar na descrição (`00:00 Introdução`, `03:18 ...`).

---

## 6. AutoProfanity / Censura Automática (Mudo ou Beep)
Quando o usuário pedir para censurar palavrões, nomes de clientes ou termos sensíveis:
1. Use `transcriptPath` (timestamps palavra-a-palavra de `ai_transcribe`) e localize todas as ocorrências das palavras alvo (`startSec`, `endSec`).
2. Crie backup na pasta `Backups` (`premiere_backup(action="snapshot")`).
3. **Opção Mudo Suave (100% nativa):** chame `audio_mix(action="mix_duck")` em `A1` passando `duckingRanges` sobre cada palavra proibida com `duckDb: -60`, `baseDb: 0`, `fadeSec: 0.03`.
4. **Opção Beep 1 kHz:** se o usuário pedir som de censura (*beep*), mute via `duckDb: -60` na A1 e insira um WAV 1 kHz gerado localmente via `timeline_edit(mode="insert_media")` em trilha de áudio auxiliar (`A3`).

---

## 7. AutoRepeat PRO em 1 Clique (Múltiplos Takes + "Peraí/Errei" + Checkpoint)
1. Chame `ai_rough_cut(action="detect_bad_takes", filePath=... | transcriptPath=..., styleProfileId=..., applyToTimeline=true, applyMicroCrossfades=true, saveStyleCheckpoint=true, autoBackup=true)` (ou rode primeiro com `dryRun=true` quando o usuário pedir apenas análise).
2. O motor identifica automaticamente 2 a 5+ regravações da mesma frase, falas descartadas seguidas de *"peraí / de novo / errei / corta"*, e recomeços no meio da mesma frase pelos timestamps palavra-a-palavra — mantendo sempre o **último take limpo** com micro-crossfades anti-estalo.
3. Depois, se você ajustar qualquer ponto manualmente no Premiere e pedir *"aprenda com meus ajustes"*, o `ai_profile_and_style(action="style_*")(action="learn_from_diff")` compara direto com o checkpoint salvo e calibra seu respiro exato de corte.

---

## 8. AutoPodcast Multicâmera Completo (Corte + Desativação de Câmeras Inativas)
1. Se as câmeras ainda não estiverem sincronizadas: `audio_mix(action="sync_multicam", audioPaths=[camA, camB, ...])` e alinhe os clipes com `timeline_edit(mode="edit_clips", action="move", ...)`.
2. Rode `timeline_auto_podcast(audioPaths=[mic1, mic2], applyToSequence=true, autoBackup=true)` para detectar quem fala e aplicar os razors em todas as trilhas de vídeo.
3. Inspecione a sequência (`sequence_manage(action="inspect", includeComponents=false)`) e, para cada intervalo onde um falante está inativo, desative os clipes das câmeras superiores usando `timeline_edit(mode="edit_clips", operations=[{ action: "enable", trackType: "video", trackIndex: ..., clipIndex: ..., enabled: false }])`.

---

## 9. Glossário no Whisper + Perfil por Cliente (`Brand Kit v3`)
1. Para criar ou atualizar o perfil completo de um cliente/canal: chame `ai_profile_and_style(action="kit_*")(action="save", id="cliente-x", name="Cliente X", targetAspect="9:16", captionStyle="hormozi_pop", glossary=["Termo1", "Marca2"], captionConfig={ fontName, highlightColorHex, ... }, editingDefaults={ minSilenceSec, autoZoomPattern, brollDirs, sfxDirs, sfxGainDb })`.
2. Em seguida, basta passar `brandKitId: "cliente-x"` em `ai_transcribe`, `ai_rough_cut(action="cut_by_phrase")`, `ai_captions`, `clip_motion(action="auto_zoom")` e `ai_broll` para herdar glossário, fonte, cores, diretórios de acervo e calibragem sem repetir instruções.

---

## 10. AutoSFX Sincronizado (`A3`)
- Em `clip_motion(action="auto_zoom")` ou `ai_broll`, passe `autoSfx: true`, `sfxType` (`"whoosh"`, `"pop"`, `"subtle_click"`, `"riser"`), `sfxGainDb` (ex.: `-18`) e `sfxAudioTrackIndex: 2` (`A3`).
- Se não houver arquivo local na pasta `PREMIERE_STUDIO_SFX_DIR` / `sfxDirs`, o worker sintetiza um SFX limpo via FFmpeg e coloca nos timestamps exatos com as demais trilhas travadas por segurança.

---

## 11. Edição por Texto com Gancho na Abertura (`ai_stringout`)
- Para mover uma fala impactante para os primeiros segundos e cortar trechos ruins via XML: chame `ai_stringout` com `hookRange: { startSec, endSec }`, `excludeRanges: [...]` (ou `orderedRanges` explícito) e `dryRun: true` para validar antes de gerar o `xmeml v4`.

---

## 12. Auto-Color Match entre Câmeras/Clipes (`color_lumetri`)
- Para igualar cor/exposição de um clipe B em relação a um clipe A referência: chame `color_lumetri(action="auto_match", referenceTrackIndex=0, referenceClipIndex=0, trackIndex=0, clipIndex=1)` (ou passe `referenceFilePath` / `targetFilePath`), e valide o resultado visual com `ai_qc_and_publish(action="inspect_frames", contactSheet=true)`.

---

## 13. Pacote de Publicação Completo (`ai_qc_and_publish(action="publish_package")`)
- Ao finalizar a edição: chame `ai_qc_and_publish(action="publish_package", filePath=..., transcriptPath=..., titleHint=..., addChapterMarkers=true)` para extrair as 3 melhores thumbnails nítidas com rosto, gerar contact sheet visual, criar marcadores de capítulo na timeline e salvar o relatório `ENTREGA_<nome>.md` com títulos, capítulos `00:00` e hashtags prontas.

---

## 14. Aprendizado do Seu Estilo (`ai_profile_and_style(action="style_*")` — Style DNA + Diff)
Para que o sistema aprenda e passe a editar igual a você:
1. **Aprender com edições que você já finalizou (Nível 1):**
   - Abra sua sequência editada no Premiere e chame `ai_profile_and_style(action="style_*")(action="extract_dna", profileId="meu-estilo", format="reels" | "youtube" | ..., transcriptPath=...)`.
   - Repita em 3–5 vídeos já prontos para acumular confiança (`confidence`) sobre duração média de cortes, respiro de silêncio, padrão/intensidade de zoom, B-Rolls, volumes A1/A2/A3, SFX e Lumetri.
2. **Aprender pelos seus ajustes manuais após a IA editar (Nível 2):**
   - Logo após aplicar uma edição da IA, chame `ai_profile_and_style(action="style_*")(action="save_checkpoint")` para salvar o estado baseline.
   - Depois que você ajustar manualmente no Premiere (cortes, escala, B-Rolls, volume/SFX, cor), chame `ai_profile_and_style(action="style_*")(action="learn_from_diff", profileId="meu-estilo", userNotes="opcional: motivo do ajuste")`.
3. **Registrar regras subjetivas explícitas & aplicar em futuros projetos:**
   - Sempre que você explicar um gosto pessoal (ex.: *"não corte pausas antes de frases de impacto"*), grave com `ai_profile_and_style(action="style_*")(action="record_rule", profileId="meu-estilo", ruleCategory=..., rule=...)`.
   - Para transformar o estilo aprendido em presets prontos para uso diário, execute `ai_profile_and_style(action="style_*")(action="apply_to_brand_kit", profileId="meu-estilo")`.

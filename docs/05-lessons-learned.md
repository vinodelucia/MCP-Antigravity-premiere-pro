# 05 — Lições Aprendidas em Produção (Campanhas HIGH-RETENTION-ADS & Intro Intro-Series · v4.1)

Este documento consolida **todos os erros reais, bugs de integração e refinamentos editoriais** descobertos durante a produção completa de 23 vídeos reais (`21` anúncios multi-formato `16:9 / 9:16 / 1:1` + `2` intros `16:9`) no **Adobe Premiere Pro 27.0.1 (Windows)**, junto das **correções definitivas aplicadas no código-fonte e nas regras operacionais**.

---

## 1. Bugs Técnicos Corrigidos no Código do MCP

| # | Problema Observado em Sessão | Causa Raiz | Correção Definitiva Aplicada |
| :---: | :--- | :--- | :--- |
| **1** | **Legendas `.mov` apareceram com fundo preto opaco no Premiere 2027** | `ffmpeg_utils.py` priorizava `prores_ks yuva444p10le` com `color=c=black@0.0` e `ass='...'` sem `:alpha=1` nem `colorchannelmixer=aa=0`. | `render_ass_to_alpha_mov` agora usa **`qtrle -pix_fmt argb`** como primário com `format=rgba,colorchannelmixer=aa=0,ass='...':alpha=1,format=argb` + **validação automática de transparência** (`alpha == 0 >= 50%` em frame amostral; tipicamente `~98%`). |
| **2** | **`batch_keep_ranges` e `razor` executaram cortes na sequência errada** | `30-timeline.jsx` e `50-color-audio.jsx` chamavam `qe.project.getActiveSequence()` sem garantir que `app.project.activeSequence` fosse a `params.sequenceName` solicitada. | Adicionado helper ES3 `pproEnsureActiveSequence(seq)` em `00-core.jsx`, chamado antes de todo acesso QE DOM em `razor`, `speed`, `batch_keep_ranges`, `findOrAddEffect`, `transitions.apply`, `applyMicroCrossfades`, `voicePolish` e `addTracks`. |
| **3** | **Não havia como criar faixa de áudio `A2` via MCP + `timeline.insertMedia` só inseria em vídeo** | `timeline.manageTracks` só fazia mute/lock e `timeline.insertMedia` sempre escrevia em `seq.videoTracks[]`. | `timeline.manageTracks` agora aceita `addVideoTracks` / `addAudioTracks` (via `qeSeq.addTracks`), e `timeline.insertMedia` detecta `trackType: "audio"` ou extensões `.wav/.mp3/.aac/.flac/.m4a` para inserir diretamente em `seq.audioTracks[audioTrackIndex]`. |
| **4** | **`mogrt.manage(action="update")` deixava o texto dos BadEdits como `"BADEDITS"`** | Os MOGRTs BadEdits têm múltiplas propriedades divisórias sem nome (`displayName === ""`), então o loop sobrescrevia divisores ou não atualizava o JSON `AE.ADBE Capsule`. | `mogrt.manage(action="update")` agora localiza a propriedade cujo valor atual contém `textEditValue` (JSON Capsule), atualiza `textEditValue` + `fontTextRunLength: [len]` preservando fonte/estilo e só aplica propriedades nomeadas com `displayName !== ""`. |
| **5** | **`clip_effects(inspect)` quebrava JSON em clipes com Lumetri Color** | Parâmetros internos do Lumetri no Premiere 2027 contêm caractere de controle `\u0003`, produzindo JSON inválido em `PPRO_JSON.stringify`. | `PPRO_JSON.stringify` em `00-core.jsx` agora remove caracteres de controle `[\x00-\x08\x0B\x0C\x0E-\x1F]` antes de serializar strings. |
| **6** | **`transitions.apply` falhava com `"Potência constante"` no Premiere PT-BR** | `transitions.apply` buscava apenas o nome literal sem consultar o resolver multilíngue `pproFindAudioTransition` / `pproFindVideoTransition`. | Adicionado mapa multilíngue PT-BR / EN-US / ES-ES em `transitions.apply` (`Constant Power` / `Potência constante`, `Cross Dissolve` / `Dissolução cruzada`, `Dip to Black` / `Imersão no preto`). |
| **7** | **`timeline_edit(action="move")` passava `Number` puro para `clip.move()`** | Em ExtendScript do Premiere 2027, `TrackItem.move()` espera um objeto `Time` (`pproSecondsToTime`). | Atualizado em `30-timeline.jsx` para tentar `clipM.move(pproSecondsToTime(delta))` com fallback numérico. |

---

## 2. Erros Editoriais & Guardrails Operacionais Incorporados

### A. Cortes de Silêncio e Respiro (Zero Palavra Cortada / Zero Áudio Picotando)
- **Erro cometido:** limiar agressivo (`-48 dB` / `0.085s`) e cortes baseados apenas em lacunas curtas de transcrição picotaram `INTRO_INTRO-SERIES_AULAS` (37 clipes) e beliscaram consoantes/sílabas reais (`"cer-"` em `"certificada"` e `"-ri-a"` em `"tributária"` no vídeo curto).
- **Regra obrigatória daqui em diante:**
  1. **Auditoria de forma de onda (RMS de 33 ms / 1 frame) em AMBAS as bordas** de todo corte proposto: exigir silêncio real **`< -54 dB`** antes e depois do ponto de corte, preservando **3–4 frames de descida** da soundwave no final da frase e **3 frames de subida** no ataque da próxima frase.
  2. **Na dúvida, NÃO corte:** se a energia na borda passar de `-50 dB` ou o intervalo entre frases for `< 0,25s`, manter contínuo para nunca picotar o diálogo.
  3. **Sempre remover retakes/repetições primeiro** (ex.: `"Certificada pela..."`, `"tem aulas ao vivo"`), conferindo no áudio/transcrição que a tentativa abortada saiu 100% e a boa começa em silêncio puro.

### B. Bounding Box Real & Safe Zone de Logos PNG e Letterings (`V2`)
- **Erros cometidos:**
  - `Brand-Badge.png` (`661×366` px, zero margem transparente) em `Scale = 225, Y = 0.31` ficou com `824 px` de altura e vazou **`77 px` para fora do topo** do quadro `1080p`.
  - Letterings inicialmente baixos/escondidos atrás do tronco ou grandes demais estourando margens, e `SAIBA MAIS` sobrando após o final do clipe.
  - Asset antigo de `Brand-Logos-Lockup` invisível/desatualizado no projeto.
- **Regra matemática obrigatória (SEMPRE calcular antes de aplicar):**
  1. Medir dimensões e caixa útil real (`PIL.Image.getbbox()`) de cada PNG do projeto aberto (`000f4414` etc.).
  2. Validar **todos os 4 limites** dentro da Safe Zone (`>= 5%` de margem):
     - `topPx = posY * seqH - (imgH * scale / 100) / 2 >= 0.05 * seqH`
     - `leftPx = posX * seqW - (imgW * scale / 100) / 2 >= 0.05 * seqW`
     - `rightPx = posX * seqW + (imgW * scale / 100) / 2 <= 0.95 * seqW`
  3. Referências validadas em `16:9 (1920×1080)` para Corporate Ads Pro:
     - `Brand-Badge.png` (`661×366`): **`Scale = 150`**, **`Position = [0.5, 0.34]`** (`992×549 px`, `+93 px` de margem do topo).
     - `Brand-Logos-Lockup.png` (`14764×1929`): **`Scale = 11.8`**, **`Position = [0.5, 0.31]`** (`1742×228 px`).
     - Letterings BadEdits: ocupar do meio para cima (`Y = 0.21–0.24`), respeitando margens de segurança.
     - `SAIBA MAIS`: 1 linha aberta (`"SAIBA   MAIS"` em `16:9` / `"SAIBA  MAIS"` em `1:1`) ou 2 linhas gigantes acima da cabeça em `9:16`.
  4. **Zero sobra após encerramento:** todo clipe em `V2` e `V4` DEVE obedecer `endSec <= seqEndSec - 0.10` (ou `- 0.33s` antes da Tela Final quando houver End Card).

### C. Trilha Sonora (`A2`) & Exportação Padrão Studio
- **Trilha sob diálogo:** sempre como cama discreta (`-32 dB` para trilhas `~-14 LUFS` como `The_Brass_Pendulum.wav`; `-36 dB` para trilhas mais altas `~-10 LUFS` como `The Interview 01.wav`).
  - **Com Tela Final:** subir suavemente (`0,6s`) para no máximo `-18 dB` (`-22 dB` em trilhas mais altas) apenas na entrada da Tela Final + `Constant Power` `30f` no final.
  - **Sem Tela Final (Intros/Intermissões):** trimar exatamente no `endSec` da fala + fade-out suave de `0,8s` até `-60 dB`.
- **Exportação Padrão:** `Studio_MatchSource_H264_CBR50_MaxDepth_MaxQuality.epr` (agora versionado em `infra/presets/` e instalado automaticamente pelo `setup-machine.ps1`), sempre com `workArea: 0` (entire sequence) e auditoria pós-render obrigatória (`ffprobe` + `blackdetect` + `ebur128`).

### D. Ergonomia no Windows PowerShell 5.1
- Evitar `python -c` com regex/aspas aninhadas ou f-strings no PowerShell 5.1; salvar scripts auxiliares em `scratch/*.py` e executar `python 'caminho'`.
- Usar `schedule` em vez de loops de polling ou `Start-Sleep` ao aguardar encodes longos no Adobe Media Encoder.

# 00 — Soul: Premiere Pro Studio MCP (v4.2 Unificação & Evolução)

> **Propósito em 1 frase:** Consolidar o **Premiere Pro Studio MCP** em uma arquitetura limpa ("Rack embaixo da Mesa") com **26 super-tools MCP**, ponte híbrida **UXP → CEP ES3 modular**, worker local **Python CUDA/FFmpeg/OpenCV** e painel **Apple Glass v4**, unindo todas as evoluções de produção da `v4.1` com hardening de DX, roteamento UXP preciso e apresentação de portfólio nível produção.

---

## 1. Problema Real (Framer)
O repositório raiz (`v3.1.0`, 52 tools, monorepo `packages/` + `extensions/`) e a prévia adicionada em `MCP-Antigravity/` (`v4.0/v4.1`, 26 super-tools, estrutura `src/` + `infra/` + 7 correções reais de produção) estão divergentes. Precisamos unificar ambos na raiz sem perder o histórico Git/portfólio, eliminando a duplicação e fechando os últimos gaps de engenharia:
1. **Unificação segura:** promover 100% da arquitetura `v4.1` (26 super-tools, 8 módulos ES3, 6 Brand Kits, 2 Style Profiles, preset AME e 7 fixes de produção) para a raiz com tag `v3.1.0-legacy`.
2. **Roteamento UXP/CEP preciso:** evitar que `premiere-uxp` anuncie capabilities de escrita ainda não implementadas em `handleRpc`, eliminando roundtrips desnecessários antes do fallback CEP.
3. **DX Windows/PowerShell & Portfólio:** eliminar falhas de `ExecutionPolicy` (`npm.cmd`) nos scripts `infra/scripts/`, atualizar o `README.md` em inglês (GitHub Aesthetic) para a v4.2 e remover a subpasta duplicada `MCP-Antigravity/`.

---

## 2. Entidades Principais do Domínio
- **Sequence & Timeline (`Premiere DOM / QE DOM`):** unidade viva editada no Premiere (trilhas `V1..Vn`, `A1..An`, clipes, marcadores, efeitos, keyframes, bin `Backups`), sempre protegida por `pproEnsureActiveSequence(seq)`.
- **Bridge Session (`UXP Primary → CEP Fallback`):** canal WebSocket local autenticado (`127.0.0.1:37219`) com roteamento exato por capability e garantia *never-blind-retry*.
- **Media Artifact & Cache (`Local Worker Python`):** transcrições (`transcriptPath`), pré-processamento (`preprocessPath`), legendas alpha `.mov` (`qtrle argb` validado), B-Rolls/SFX cacheados e folhas de contato (`contactSheet`).
- **Brand Kit & Style Profile (`src/database/seeds/`):** 6 Brand Kits + 2 Style Profiles treinados (`high-retention-ads-style.json` e `corporate-ads-pro.json`).
- **Safety Snapshot (`Backups`):** clone carimbado `Nome__BACKUP_YYYYMMDD_HHMMSS` criado antes de mutações destrutivas.

---

## 3. Decisões Fundadoras (Arbiter — C-Level)
1. **Regra das ≤ 28 Super-Tools MCP (Alvo exato: 26 tools):** preservar 100% das 52 capacidades originais abaixo do teto de 29 tools do Antigravity (~45% menos tokens fixos por turno).
2. **Rack Limpo (`src/`, `docs/`, `.pipeline/`, `tests/`, `infra/`):** separação estrita de responsabilidades (`frontend` nunca acessa `database`; HTTP externo isolado em `src/apis/`).
3. **Zero Regressão de Produção:** manter intactas todas as 7 correções da `05-lessons-learned.md`, o preset AME CBR 50 Mbps, o modelo `face_detection_yunet_2023mar.onnx` e os perfis treinados.
4. **Preservação de Portfólio & Histórico:** tag `v3.1.0-legacy` antes da migração na Onda 3, mantendo `LICENSE` (MIT) e atualizando `README.md` em inglês (GitHub Aesthetic).
5. **Guardrails ES3 & Stdio:** 8 módulos ES3 compilados com lint automático (`0 issues`) e `0` bytes não-JSON-RPC em `stdout`.

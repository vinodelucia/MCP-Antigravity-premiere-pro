"""Style DNA Extraction & Continuous Diff Learning Engine (Level 1 + Level 2)."""

from __future__ import annotations

import hashlib
import math
import statistics
from datetime import datetime, timezone
from typing import Any

from .viral import DEFAULT_FILLERS, _tokenize


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _median(vals: list[float], default: float = 0.0) -> float:
    cleaned = [float(v) for v in vals if v is not None]
    if not cleaned:
        return default
    return float(statistics.median(cleaned))


def _percentile(vals: list[float], q: float, default: float = 0.0) -> float:
    if not vals:
        return default
    s = sorted(float(v) for v in vals)
    idx = max(0, min(len(s) - 1, int(round((len(s) - 1) * q))))
    return s[idx]


def _make_rule(category: str, rule: str, source: str, weight: float = 1.0, reason: str | None = None) -> dict[str, Any]:
    rid = hashlib.sha1(f"{category}:{rule.lower()}".encode("utf-8")).hexdigest()[:10]
    out: dict[str, Any] = {
        "id": f"rule_{rid}",
        "category": category,
        "rule": rule,
        "weight": round(float(weight), 2),
        "source": source,
        "updatedAt": _now_iso(),
    }
    if reason:
        out["reason"] = reason
    return out


def extract_style_dna(
    snapshot: dict[str, Any],
    transcript_words: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    v_tracks = snapshot.get("videoTracks") or []
    a_tracks = snapshot.get("audioTracks") or []
    seq_name = str(snapshot.get("sequenceName") or snapshot.get("name") or "Sequence")
    seq_dur = float(snapshot.get("durationSec") or 0.0)

    v1_clips = [c for c in ((v_tracks[0].get("clips") if v_tracks else None) or []) if not c.get("disabled")]
    v1_clips.sort(key=lambda c: float(c.get("startSec", 0.0)))

    if seq_dur <= 0.0 and v1_clips:
        seq_dur = max(float(c.get("endSec", 0.0)) for c in v1_clips)

    # --- 1. Pacing & Structural Decisions ---
    v1_durs = [max(0.05, float(c.get("endSec", 0.0)) - float(c.get("startSec", 0.0))) for c in v1_clips]
    avg_clip_dur = round(_median(v1_durs, default=seq_dur), 3) if v1_durs else 0.0
    hook_durs = [
        max(0.05, float(c.get("endSec", 0.0)) - float(c.get("startSec", 0.0)))
        for c in v1_clips
        if float(c.get("startSec", 0.0)) < 10.0
    ]
    hook_avg_dur = round(_median(hook_durs, default=avg_clip_dur), 3) if v1_durs else 0.0

    pulls_hook = False
    if len(v1_clips) >= 2:
        c0_in = float(v1_clips[0].get("inPointSec", 0.0))
        c1_in = float(v1_clips[1].get("inPointSec", 0.0))
        if c0_in > c1_in + 5.0:
            pulls_hook = True

    silence_gaps: list[float] = []
    for i in range(len(v1_clips) - 1):
        cur, nxt = v1_clips[i], v1_clips[i + 1]
        cur_media = str(cur.get("mediaPath") or "")
        nxt_media = str(nxt.get("mediaPath") or "")
        if cur_media and nxt_media and cur_media != nxt_media:
            continue
        jump = float(nxt.get("inPointSec", 0.0)) - float(cur.get("outPointSec", 0.0))
        if 0.15 <= jump <= 8.0:
            silence_gaps.append(jump)
    min_silence_cut = round(min(silence_gaps), 3) if silence_gaps else 0.45

    cut_paddings: list[float] = []
    removed_filler_ratio = 0.0
    if transcript_words and v1_clips:
        source_windows = [
            (float(c.get("inPointSec", 0.0)), float(c.get("outPointSec", 0.0)))
            for c in v1_clips
            if float(c.get("outPointSec", 0.0)) > float(c.get("inPointSec", 0.0))
        ]
        for w_start, w_end in source_windows:
            inside = [
                w for w in transcript_words
                if float(w.get("endSec", 0.0)) >= w_start - 0.05 and float(w.get("startSec", 0.0)) <= w_end + 0.05
            ]
            if inside:
                lead = max(0.0, float(inside[0]["startSec"]) - w_start)
                trail = max(0.0, w_end - float(inside[-1]["endSec"]))
                if lead <= 0.6:
                    cut_paddings.append(lead)
                if trail <= 0.6:
                    cut_paddings.append(trail)

        total_fillers = 0
        removed_fillers = 0
        for w in transcript_words:
            toks = _tokenize(str(w.get("word", "")))
            if not toks:
                continue
            if toks[0] in DEFAULT_FILLERS:
                total_fillers += 1
                mid = (float(w.get("startSec", 0.0)) + float(w.get("endSec", 0.0))) * 0.5
                kept = any(ws <= mid <= we for ws, we in source_windows)
                if not kept:
                    removed_fillers += 1
        if total_fillers > 0:
            removed_filler_ratio = round(removed_fillers / float(total_fillers), 3)

    est_cut_padding = round(_median(cut_paddings, default=0.08), 3) if cut_paddings else 0.08

    # --- 2. Motion / AutoZoom ---
    scales = [
        float(c["scaleValue"])
        for c in v1_clips
        if c.get("scaleValue") is not None and float(c["scaleValue"]) > 1.0
    ]
    base_scale = _percentile(scales, 0.25, default=100.0) if scales else 100.0
    boosts = [
        ((sc / base_scale) - 1.0) * 100.0
        for sc in scales
        if base_scale > 0 and sc > base_scale * 1.03
    ]
    uses_kf_scale = any(bool(c.get("scaleTimeVarying")) for c in v1_clips)
    zoom_events = len(boosts) + (sum(1 for c in v1_clips if c.get("scaleTimeVarying")) if not boosts else 0)
    avg_zoom_boost = round(_median(boosts, default=0.0), 2) if boosts else (12.0 if uses_kf_scale else 0.0)
    zoom_freq = round(seq_dur / float(max(1, zoom_events)), 2) if zoom_events > 0 and seq_dur > 0 else 0.0

    if uses_kf_scale and not boosts:
        zoom_pattern = "punch_in_out"
    elif uses_kf_scale and boosts:
        zoom_pattern = "punch_in_out"
    elif len(boosts) >= 1 and len(v1_clips) >= 2:
        zoom_pattern = "alternating_cuts"
    else:
        zoom_pattern = "static"

    # --- 3. B-Roll (V2+) ---
    broll_clips = []
    for tr in v_tracks[1:]:
        for c in tr.get("clips") or []:
            if not c.get("disabled"):
                broll_clips.append(c)
    broll_durs = [max(0.1, float(c.get("endSec", 0.0)) - float(c.get("startSec", 0.0))) for c in broll_clips]
    total_broll_dur = sum(broll_durs)
    uses_broll = len(broll_clips) > 0
    avg_broll_dur = round(_median(broll_durs, default=0.0), 2) if uses_broll else 0.0
    broll_freq = round(seq_dur / float(len(broll_clips)), 2) if uses_broll and seq_dur > 0 else 0.0
    broll_cov = round(min(100.0, (total_broll_dur / seq_dur) * 100.0), 2) if uses_broll and seq_dur > 0 else 0.0

    # --- 4. Audio (A1 Voice, A2 Music, A3 SFX) ---
    def _track_gains(idx: int) -> tuple[list[float], bool, list[float]]:
        if idx >= len(a_tracks):
            return [], False, []
        clips = [c for c in (a_tracks[idx].get("clips") or []) if not c.get("disabled")]
        gains = [float(c["gainDb"]) for c in clips if c.get("gainDb") is not None]
        kf = any(bool(c.get("levelTimeVarying")) for c in clips)
        starts = [float(c.get("startSec", 0.0)) for c in clips]
        return gains, kf, starts

    a1_gains, _, _ = _track_gains(0)
    a2_gains, a2_duck, _ = _track_gains(1)
    a3_gains, _, a3_starts = _track_gains(2)

    voice_db = round(_median(a1_gains, default=0.0), 2)
    music_db = round(_median(a2_gains), 2) if a2_gains else None
    sfx_db = round(_median(a3_gains), 2) if a3_gains else None
    sfx_freq = round(seq_dur / float(len(a3_starts)), 2) if a3_starts and seq_dur > 0 else None

    # --- 5. Lumetri Color ---
    lumetri_buckets: dict[str, list[float]] = {}
    for c in v1_clips:
        lum = c.get("lumetri")
        if isinstance(lum, dict):
            for k, v in lum.items():
                if isinstance(v, (int, float)):
                    lumetri_buckets.setdefault(k, []).append(float(v))
    lumetri_avg = {k: round(_median(vs), 2) for k, vs in lumetri_buckets.items()} if lumetri_buckets else None

    # --- 6. Infer Concrete Style Rules ---
    inferred_rules: list[dict[str, Any]] = []
    if avg_clip_dur > 0 and avg_clip_dur <= 4.5:
        inferred_rules.append(_make_rule("pacing", f"Cortes ágeis (duração média ~{avg_clip_dur}s/clipe).", "dna"))
    elif avg_clip_dur > 6.5:
        inferred_rules.append(_make_rule("pacing", f"Ritmo mais cadenciado (duração média ~{avg_clip_dur}s/clipe).", "dna"))

    if pulls_hook:
        inferred_rules.append(_make_rule("narrative", "Costuma puxar uma frase forte do meio/fim como gancho na abertura.", "dna"))
    if removed_filler_ratio >= 0.6:
        inferred_rules.append(_make_rule("pacing", "Remove ativamente vícios de fala e pausas mortas.", "dna"))
    if zoom_pattern != "static" and avg_zoom_boost > 0:
        inferred_rules.append(_make_rule("zoom", f"Usa AutoZoom padrão '{zoom_pattern}' com boost ~{avg_zoom_boost}% a cada ~{zoom_freq or 8}s.", "dna"))
    if uses_broll:
        inferred_rules.append(_make_rule("broll", f"Insere B-Roll na V2+ (~{avg_broll_dur}s cada, cobertura {broll_cov}%).", "dna"))
    if a2_duck:
        inferred_rules.append(_make_rule("audio", "Aplica ducking de volume na trilha musical (A2) durante a fala.", "dna"))
    if sfx_db is not None:
        inferred_rules.append(_make_rule("audio", f"Usa SFX na A3 em ~{sfx_db} dB.", "dna"))

    return {
        "sequenceName": seq_name,
        "durationSec": round(seq_dur, 3),
        "clipCountV1": len(v1_clips),
        "brollCount": len(broll_clips),
        "sfxCount": len(a3_starts),
        "pacing": {
            "avgClipDurationSec": avg_clip_dur,
            "hookAvgClipDurationSec": hook_avg_dur,
            "estimatedCutPaddingSec": est_cut_padding,
            "minSilenceCutSec": min_silence_cut,
            "removedFillerRatio": removed_filler_ratio,
            "pullsOpeningHook": pulls_hook,
        },
        "motion": {
            "preferredZoomPattern": zoom_pattern,
            "avgZoomBoostPct": avg_zoom_boost,
            "zoomFrequencySec": zoom_freq,
            "usesKeyframedScale": uses_kf_scale,
        },
        "broll": {
            "usesBroll": uses_broll,
            "brollFrequencySec": broll_freq,
            "avgBrollDurationSec": avg_broll_dur,
            "brollCoveragePct": broll_cov,
        },
        "audio": {
            "voiceAvgGainDb": voice_db,
            "musicAvgGainDb": music_db,
            "musicUsesDucking": a2_duck,
            "sfxAvgGainDb": sfx_db,
            "sfxFrequencySec": sfx_freq,
        },
        "color": {
            "lumetriAvg": lumetri_avg,
        },
        "inferredRules": inferred_rules,
    }


def diff_style_snapshots(
    before_snapshot: dict[str, Any],
    after_snapshot: dict[str, Any],
    user_notes: str | None = None,
) -> dict[str, Any]:
    before_dna = extract_style_dna(before_snapshot)
    after_dna = extract_style_dna(after_snapshot)

    b_v1 = [c for c in (((before_snapshot.get("videoTracks") or [{}])[0]).get("clips") or []) if not c.get("disabled")]
    a_v1 = [c for c in (((after_snapshot.get("videoTracks") or [{}])[0]).get("clips") or []) if not c.get("disabled")]

    trim_start_ms: list[float] = []
    trim_end_ms: list[float] = []
    for bc in b_v1:
        b_in = float(bc.get("inPointSec", 0.0))
        b_out = float(bc.get("outPointSec", 0.0))
        best = None
        best_dist = 1.5
        for ac in a_v1:
            dist = abs(float(ac.get("inPointSec", 0.0)) - b_in)
            if dist < best_dist:
                best_dist = dist
                best = ac
        if best is not None:
            trim_start_ms.append((float(best.get("inPointSec", 0.0)) - b_in) * 1000.0)
            trim_end_ms.append((float(best.get("outPointSec", 0.0)) - b_out) * 1000.0)

    avg_start_ms = round(_median(trim_start_ms, 0.0), 1) if trim_start_ms else 0.0
    avg_end_ms = round(_median(trim_end_ms, 0.0), 1) if trim_end_ms else 0.0

    delta_zoom = round(after_dna["motion"]["avgZoomBoostPct"] - before_dna["motion"]["avgZoomBoostPct"], 2)
    delta_broll_count = after_dna["brollCount"] - before_dna["brollCount"]
    delta_broll_dur = round(after_dna["broll"]["avgBrollDurationSec"] - before_dna["broll"]["avgBrollDurationSec"], 2)
    delta_a1_db = round(after_dna["audio"]["voiceAvgGainDb"] - before_dna["audio"]["voiceAvgGainDb"], 2)

    b_sfx = before_dna["audio"]["sfxAvgGainDb"]
    a_sfx = after_dna["audio"]["sfxAvgGainDb"]
    delta_sfx_db = round(a_sfx - b_sfx, 2) if (b_sfx is not None and a_sfx is not None) else None

    lum_b = before_dna["color"].get("lumetriAvg") or {}
    lum_a = after_dna["color"].get("lumetriAvg") or {}
    lum_deltas = {
        k: round(float(lum_a[k]) - float(lum_b.get(k, 0.0)), 2)
        for k in lum_a
        if abs(float(lum_a[k]) - float(lum_b.get(k, 0.0))) >= 0.05
    }

    learned_rules: list[dict[str, Any]] = []
    summary_parts: list[str] = []

    if avg_start_ms <= -25.0 or avg_end_ms >= 25.0:
        learned_rules.append(_make_rule("pacing", "Usuário prefere cortes com um pouco mais de respiro nas bordas (+25ms+).", "diff", weight=1.6))
        summary_parts.append(f"respiro +{round(max(-avg_start_ms, avg_end_ms))}ms")
    elif avg_start_ms >= 25.0 or avg_end_ms <= -25.0:
        learned_rules.append(_make_rule("pacing", "Usuário prefere cortes ainda mais secos e rentes à fala.", "diff", weight=1.6))
        summary_parts.append("cortes mais secos")

    if abs(delta_zoom) >= 1.5:
        direction = "mais sutil" if delta_zoom < 0 else "mais intenso"
        learned_rules.append(_make_rule("zoom", f"Usuário ajustou intensidade do AutoZoom para ficar {direction} (~{after_dna['motion']['avgZoomBoostPct']}%).", "diff", weight=1.8))
        summary_parts.append(f"zoom {after_dna['motion']['avgZoomBoostPct']}%")

    if delta_broll_count < 0:
        learned_rules.append(_make_rule("broll", "Usuário removeu excesso de B-Rolls: usar intervalos ligeiramente maiores.", "diff", weight=1.5))
        summary_parts.append(f"menos B-Roll ({delta_broll_count})")
    elif delta_broll_count > 0:
        learned_rules.append(_make_rule("broll", "Usuário adicionou mais B-Rolls: aumentar frequência visual na V2.", "diff", weight=1.5))
        summary_parts.append(f"mais B-Roll (+{delta_broll_count})")

    if delta_sfx_db is not None and abs(delta_sfx_db) >= 1.5:
        learned_rules.append(_make_rule("audio", f"Preferência real de volume para SFX na A3 em torno de {a_sfx} dB.", "diff", weight=1.8))
        summary_parts.append(f"SFX {a_sfx} dB")

    if lum_deltas:
        learned_rules.append(_make_rule("color", f"Ajuste manual de Lumetri detectado após IA ({', '.join(lum_deltas.keys())}).", "diff", weight=1.5))
        summary_parts.append("ajuste Lumetri")

    if user_notes and user_notes.strip():
        learned_rules.append(_make_rule("narrative", user_notes.strip(), "user", weight=2.5, reason="Nota explícita pós-revisão"))
        summary_parts.append("nota do usuário")

    return {
        "sequenceName": after_dna["sequenceName"],
        "beforeDna": before_dna,
        "afterDna": after_dna,
        "deltas": {
            "avgTrimDeltaStartMs": avg_start_ms,
            "avgTrimDeltaEndMs": avg_end_ms,
            "deltaZoomBoostPct": delta_zoom,
            "brollCountDelta": delta_broll_count,
            "deltaBrollDurSec": delta_broll_dur,
            "deltaA1Db": delta_a1_db,
            "deltaSfxDb": delta_sfx_db,
            "lumetriDeltas": lum_deltas,
        },
        "learnedRules": learned_rules,
        "summary": "; ".join(summary_parts) if summary_parts else "Ajustes finos menores sincronizados.",
    }


def merge_style_profile(
    existing: dict[str, Any] | None,
    new_dna: dict[str, Any],
    diff_result: dict[str, Any] | None = None,
    profile_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    meta = profile_meta or {}
    is_diff = diff_result is not None
    prev = dict(existing) if existing else {}

    samples = int(prev.get("samplesAnalyzed", 0)) + (0 if is_diff else 1)
    diffs = int(prev.get("diffSessionsLearned", 0)) + (1 if is_diff else 0)
    alpha = 0.45 if is_diff else max(0.2, 1.0 / float(max(1, samples)))

    def _ema(old_val: Any, new_val: Any, decimals: int = 3) -> float:
        if new_val is None:
            return round(float(old_val or 0.0), decimals)
        if not prev or old_val is None:
            return round(float(new_val), decimals)
        return round((1.0 - alpha) * float(old_val) + alpha * float(new_val), decimals)

    def _ema_opt(old_val: Any, new_val: Any, decimals: int = 2) -> float | None:
        if new_val is None:
            return round(float(old_val), decimals) if old_val is not None else None
        if not prev or old_val is None:
            return round(float(new_val), decimals)
        return round((1.0 - alpha) * float(old_val) + alpha * float(new_val), decimals)

    p_old = prev.get("pacing") or {}
    m_old = prev.get("motion") or {}
    b_old = prev.get("broll") or {}
    a_old = prev.get("audio") or {}
    c_old = prev.get("color") or {}

    p_new = new_dna["pacing"]
    m_new = new_dna["motion"]
    b_new = new_dna["broll"]
    a_new = new_dna["audio"]
    c_new = new_dna["color"]

    # Adjust cut padding lightly from trim delta if learning from diff
    est_pad = p_new["estimatedCutPaddingSec"]
    if diff_result and prev.get("pacing"):
        d_start = float(diff_result["deltas"].get("avgTrimDeltaStartMs", 0.0))
        d_end = float(diff_result["deltas"].get("avgTrimDeltaEndMs", 0.0))
        delta_pad_sec = ((-d_start + d_end) / 2000.0)
        est_pad = max(0.02, min(0.35, float(p_old.get("estimatedCutPaddingSec", 0.08)) + alpha * delta_pad_sec))

    # Merge Lumetri averages
    merged_lum: dict[str, float] | None = dict(c_old.get("lumetriAvg") or {}) if c_old.get("lumetriAvg") else None
    if isinstance(c_new.get("lumetriAvg"), dict):
        merged_lum = merged_lum or {}
        for k, v in c_new["lumetriAvg"].items():
            merged_lum[k] = _ema(merged_lum.get(k), v, decimals=2)

    # Merge & reinforce learnedRules
    rules_map: dict[str, dict[str, Any]] = {}
    for r in prev.get("learnedRules") or []:
        if isinstance(r, dict) and r.get("id"):
            rules_map[r["id"]] = dict(r)
    incoming_rules = (diff_result.get("learnedRules") if diff_result else None) or new_dna.get("inferredRules") or []
    for r in incoming_rules:
        rid = r["id"]
        if rid in rules_map:
            rules_map[rid]["weight"] = round(min(10.0, float(rules_map[rid].get("weight", 1.0)) + 0.5), 2)
            rules_map[rid]["updatedAt"] = _now_iso()
        else:
            rules_map[rid] = dict(r)

    sorted_rules = sorted(rules_map.values(), key=lambda x: float(x.get("weight", 1.0)), reverse=True)[:15]
    confidence = round(min(0.98, 1.0 - math.exp(-(samples + 1.5 * diffs) / 4.0)), 2)

    history = list(prev.get("history") or [])
    history.append({
        "timestamp": _now_iso(),
        "kind": "learn_from_diff" if is_diff else "extract_dna",
        "sequenceName": str(new_dna.get("sequenceName") or "Sequence"),
        "summary": diff_result["summary"] if diff_result else f"DNA extraído ({new_dna.get('clipCountV1', 0)} clipes V1).",
    })
    history = history[-20:]

    return {
        "id": str(meta.get("id") or prev.get("id") or "default-user-style"),
        "name": str(meta.get("name") or prev.get("name") or "Meu Estilo Padrão"),
        "format": str(meta.get("format") or prev.get("format") or "general"),
        "samplesAnalyzed": samples,
        "diffSessionsLearned": diffs,
        "confidence": confidence,
        "pacing": {
            "avgClipDurationSec": _ema(p_old.get("avgClipDurationSec"), p_new["avgClipDurationSec"]),
            "hookAvgClipDurationSec": _ema(p_old.get("hookAvgClipDurationSec"), p_new["hookAvgClipDurationSec"]),
            "estimatedCutPaddingSec": round(float(est_pad), 3),
            "minSilenceCutSec": _ema(p_old.get("minSilenceCutSec"), p_new["minSilenceCutSec"]),
            "removedFillerRatio": _ema(p_old.get("removedFillerRatio"), p_new["removedFillerRatio"]),
            "pullsOpeningHook": bool(p_new["pullsOpeningHook"] or p_old.get("pullsOpeningHook", False)),
        },
        "motion": {
            "preferredZoomPattern": m_new["preferredZoomPattern"] if (m_new["preferredZoomPattern"] != "static" or not m_old) else m_old.get("preferredZoomPattern", "static"),
            "avgZoomBoostPct": _ema(m_old.get("avgZoomBoostPct"), m_new["avgZoomBoostPct"], 2),
            "zoomFrequencySec": _ema(m_old.get("zoomFrequencySec"), m_new["zoomFrequencySec"], 2),
            "usesKeyframedScale": bool(m_new["usesKeyframedScale"] or m_old.get("usesKeyframedScale", False)),
        },
        "broll": {
            "usesBroll": bool(b_new["usesBroll"] or b_old.get("usesBroll", False)),
            "brollFrequencySec": _ema(b_old.get("brollFrequencySec"), b_new["brollFrequencySec"], 2),
            "avgBrollDurationSec": _ema(b_old.get("avgBrollDurationSec"), b_new["avgBrollDurationSec"], 2),
            "brollCoveragePct": _ema(b_old.get("brollCoveragePct"), b_new["brollCoveragePct"], 2),
        },
        "audio": {
            "voiceAvgGainDb": _ema(a_old.get("voiceAvgGainDb"), a_new["voiceAvgGainDb"], 2),
            "musicAvgGainDb": _ema_opt(a_old.get("musicAvgGainDb"), a_new["musicAvgGainDb"], 2),
            "musicUsesDucking": bool(a_new["musicUsesDucking"] or a_old.get("musicUsesDucking", False)),
            "sfxAvgGainDb": _ema_opt(a_old.get("sfxAvgGainDb"), a_new["sfxAvgGainDb"], 2),
            "sfxFrequencySec": _ema_opt(a_old.get("sfxFrequencySec"), a_new["sfxFrequencySec"], 2),
        },
        "color": {
            "lumetriAvg": merged_lum,
        },
        "learnedRules": sorted_rules,
        "history": history,
        "updatedAt": _now_iso(),
        "builtIn": bool(prev.get("builtIn", False)),
    }

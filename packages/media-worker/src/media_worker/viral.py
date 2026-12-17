"""AutoRepeat bad-take detection and AutoViral highlight scoring."""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9à-ÿ]+", text.lower())


def _norm_tokens_ascii(text: str) -> list[str]:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    ascii_folded = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.findall(r"[a-z0-9]+", ascii_folded)


DEFAULT_RETAKE_CUES: tuple[str, ...] = (
    "de novo",
    "errei",
    "perai",
    "pera ai",
    "espera ai",
    "corta",
    "corta isso",
    "corta essa",
    "calma",
    "calma ai",
    "desculpa",
    "voltando",
    "recomecando",
    "regravando",
    "tres dois um",
    "3 2 1",
    "vamos la de novo",
    "nao ficou bom",
    "deixa eu fazer de novo",
    "faz de novo",
    "start over",
    "take two",
    "cut that",
    "sorry again",
)


def _jaccard_similarity(a: list[str], b: list[str]) -> float:
    if not a or not b:
        return 0.0
    sa, sb = set(a), set(b)
    return len(sa & sb) / float(len(sa | sb))


def _prefix_overlap(a: list[str], b: list[str]) -> float:
    if not a or not b:
        return 0.0
    n = min(len(a), len(b), 4)
    matches = sum(1 for i in range(n) if a[i] == b[i])
    return matches / float(n)


def _containment_ratio(shorter: list[str], longer: list[str]) -> float:
    if not shorter or not longer:
        return 0.0
    ss, sl = set(shorter), set(longer)
    return len(ss & sl) / float(max(1, len(ss)))


def detect_bad_takes(
    segments: list[dict[str, Any]],
    words: list[dict[str, Any]] | None = None,
    similarity_threshold: float = 0.50,
    max_gap_sec: float = 18.0,
    lookahead_segments: int = 4,
    custom_retake_cues: list[str] | None = None,
    padding_before_sec: float = 0.08,
    padding_after_sec: float = 0.10,
    duration_sec: float | None = None,
) -> dict[str, Any]:
    if not segments:
        return {
            "badTakeCount": 0,
            "badTakes": [],
            "cutRanges": [],
            "keepRanges": [],
            "removedSeconds": 0.0,
        }

    cues_folded: list[str] = list(DEFAULT_RETAKE_CUES)
    for c in custom_retake_cues or []:
        toks = _norm_tokens_ascii(c)
        if toks:
            cues_folded.append(" ".join(toks))

    seg_tokens = [_norm_tokens_ascii(str(s.get("text", ""))) for s in segments]
    flagged: dict[int, dict[str, Any]] = {}
    is_cue_idx: set[int] = set()

    # Pass 1: Detect explicit retake cues ("peraí", "errei", "de novo", "corta", etc.)
    for i, seg in enumerate(segments):
        toks = seg_tokens[i]
        if not toks or len(toks) > 8:
            continue
        joined = " ".join(toks)
        matched_cue = next(
            (cue for cue in cues_folded if joined == cue or f" {cue} " in f" {joined} "),
            None,
        )
        if matched_cue:
            is_cue_idx.add(i)
            flagged[i] = {
                "segmentIndex": i,
                "startSec": round(float(seg["startSec"]), 3),
                "endSec": round(float(seg["endSec"]), 3),
                "text": str(seg.get("text", "")),
                "replacedByText": str(segments[i + 1].get("text", "")) if i + 1 < len(segments) else "",
                "replacedByIndex": (i + 1) if i + 1 < len(segments) else None,
                "reason": "retake_cue",
                "confidence": 0.96,
            }
            if i > 0 and (i - 1) not in flagged:
                prev = segments[i - 1]
                prev_gap = float(seg["startSec"]) - float(prev["endSec"])
                prev_txt = str(prev.get("text", "")).strip()
                prev_toks = seg_tokens[i - 1]
                if prev_gap <= max_gap_sec and (len(prev_toks) <= 6 or not prev_txt.endswith((".", "!", "?"))):
                    flagged[i - 1] = {
                        "segmentIndex": i - 1,
                        "startSec": round(float(prev["startSec"]), 3),
                        "endSec": round(float(prev["endSec"]), 3),
                        "text": prev_txt,
                        "replacedByText": str(segments[i + 1].get("text", "")) if i + 1 < len(segments) else "",
                        "replacedByIndex": (i + 1) if i + 1 < len(segments) else None,
                        "reason": "abandoned_before_cue",
                        "confidence": 0.88,
                    }

    # Pass 2: Multi-take lookahead (catches 2..N attempts even across retake cues)
    n_segs = len(segments)
    for i in range(n_segs - 1):
        if i in flagged:
            continue
        tok_a = seg_tokens[i]
        if len(tok_a) < 2:
            continue
        cur = segments[i]
        best_match: tuple[int, float, bool] | None = None

        steps_checked = 0
        for j in range(i + 1, min(n_segs, i + 1 + max(1, lookahead_segments) + len(is_cue_idx))):
            if j in is_cue_idx:
                continue
            nxt = segments[j]
            gap = float(nxt["startSec"]) - float(cur["endSec"])
            if gap > max_gap_sec:
                break
            steps_checked += 1
            if steps_checked > max(1, lookahead_segments):
                break

            tok_b = seg_tokens[j]
            if len(tok_b) < 2:
                continue

            jacc = _jaccard_similarity(tok_a, tok_b)
            pref = _prefix_overlap(tok_a, tok_b)
            head_n = min(len(tok_a), len(tok_b), 8)
            seq_r = SequenceMatcher(None, " ".join(tok_a[:head_n]), " ".join(tok_b[:head_n])).ratio()
            contain = _containment_ratio(tok_a, tok_b) if len(tok_a) <= len(tok_b) else 0.0

            is_false_start = len(tok_a) < len(tok_b) and (pref >= 0.60 or contain >= 0.72)
            score = max(
                jacc,
                0.7 * pref + 0.3 * jacc,
                seq_r,
                0.85 * contain if len(tok_a) >= 2 and len(tok_a) <= len(tok_b) else 0.0,
            )
            if score >= similarity_threshold or is_false_start:
                best_match = (j, score, is_false_start)

        if best_match is not None:
            j_idx, sc, is_fs = best_match
            flagged[i] = {
                "segmentIndex": i,
                "startSec": round(float(cur["startSec"]), 3),
                "endSec": round(float(cur["endSec"]), 3),
                "text": str(cur.get("text", "")),
                "replacedByText": str(segments[j_idx].get("text", "")),
                "replacedByIndex": j_idx,
                "reason": "false_start" if is_fs else "repeated_take",
                "confidence": round(min(1.0, max(sc, 0.78 if is_fs else 0.0)), 3),
            }

    # Pass 3: Intra-segment word-level restart detection (stutter/restart inside 1 Whisper segment)
    intra_restarts: list[dict[str, Any]] = []
    if words:
        for i, seg in enumerate(segments):
            if i in flagged:
                continue
            s0 = float(seg["startSec"])
            e0 = float(seg["endSec"])
            seg_words = [
                w for w in words
                if float(w.get("endSec", 0.0)) >= s0 - 0.05 and float(w.get("startSec", 0.0)) <= e0 + 0.05
            ]
            if len(seg_words) < 5:
                continue
            w_toks = [_norm_tokens_ascii(str(w.get("word", ""))) for w in seg_words]
            flat = [t[0] if t else "" for t in w_toks]

            found_cut: dict[str, Any] | None = None
            for p in range(min(3, len(flat) - 4)):
                for n in (3, 2):
                    if p + n >= len(flat):
                        continue
                    pat = flat[p : p + n]
                    if any(not tok for tok in pat) or len(set(pat)) < 2:
                        continue
                    for k in range(p + n, min(len(flat) - n + 1, 11)):
                        if flat[k : k + n] == pat:
                            cut_start = float(seg_words[0]["startSec"])
                            cut_end = float(seg_words[k]["startSec"]) - min(padding_before_sec, 0.06)
                            if cut_end > cut_start + 0.12:
                                found_cut = {
                                    "segmentIndex": i,
                                    "startSec": round(cut_start, 3),
                                    "endSec": round(cut_end, 3),
                                    "text": " ".join(str(w.get("word", "")) for w in seg_words[:k]).strip(),
                                    "replacedByText": " ".join(str(w.get("word", "")) for w in seg_words[k:]).strip(),
                                    "replacedByIndex": i,
                                    "reason": "intra_segment_restart",
                                    "confidence": 0.87,
                                }
                                break
                    if found_cut:
                        break
                if found_cut:
                    break
            if found_cut:
                intra_restarts.append(found_cut)

    bad_takes = sorted(list(flagged.values()) + intra_restarts, key=lambda x: (x["startSec"], x["segmentIndex"]))

    # Pass 4: Build clean cutRanges & complementary keepRanges (bridging dead gaps across consecutive bad takes)
    raw_cuts: list[dict[str, float]] = []
    for bt in bad_takes:
        idx = bt["segmentIndex"]
        cs = float(bt["startSec"])
        ce = float(bt["endSec"])
        if bt["reason"] != "intra_segment_restart":
            # If next kept segment starts soon after, consume pause right up to padding_before_sec before clean speech
            nxt_idx = idx + 1
            while nxt_idx < n_segs and nxt_idx in flagged:
                nxt_idx += 1
            if nxt_idx < n_segs:
                nxt_start = float(segments[nxt_idx]["startSec"])
                if nxt_start > ce:
                    ce = max(ce, nxt_start - padding_before_sec)
            # If previous segment is also flagged, bridge across the dead gap between failed attempts
            if idx > 0 and (idx - 1) in flagged:
                prev_end = float(segments[idx - 1]["endSec"])
                if cs >= prev_end:
                    cs = prev_end
            elif idx > 0:
                prev_end = float(segments[idx - 1]["endSec"])
                if cs > prev_end + padding_after_sec:
                    cs = max(prev_end + padding_after_sec, cs - 0.02)
        raw_cuts.append({"startSec": round(max(0.0, cs), 3), "endSec": round(max(cs + 0.05, ce), 3)})

    merged_cuts: list[dict[str, float]] = []
    for rc in sorted(raw_cuts, key=lambda r: r["startSec"]):
        if merged_cuts and rc["startSec"] <= merged_cuts[-1]["endSec"] + 0.05:
            merged_cuts[-1]["endSec"] = round(max(merged_cuts[-1]["endSec"], rc["endSec"]), 3)
        else:
            merged_cuts.append(dict(rc))

    max_end = float(duration_sec) if duration_sec else max(
        max((float(s["endSec"]) for s in segments), default=0.0),
        max((float(w["endSec"]) for w in (words or [])), default=0.0),
    )

    keep_ranges: list[dict[str, float]] = []
    if max_end > 0.0:
        cursor = 0.0
        for cut in merged_cuts:
            if cut["startSec"] > cursor + 0.05:
                keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(cut["startSec"], 3)})
            cursor = max(cursor, cut["endSec"])
        if max_end > cursor + 0.05:
            keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(max_end, 3)})

    return {
        "badTakeCount": len(bad_takes),
        "badTakes": bad_takes,
        "cutRanges": merged_cuts,
        "keepRanges": keep_ranges,
        "removedSeconds": round(sum(c["endSec"] - c["startSec"] for c in merged_cuts), 3),
    }


HOOK_WORDS = {
    "segredo",
    "erro",
    "nunca",
    "pare",
    "como",
    "porque",
    "por que",
    "verdade",
    "melhor",
    "pior",
    "atenção",
    "cuidado",
    "descobri",
    "secret",
    "mistake",
    "never",
    "stop",
    "how",
    "why",
    "truth",
    "best",
    "worst",
}


def score_viral_candidates(
    segments: list[dict[str, Any]],
    min_duration_sec: float = 20.0,
    max_duration_sec: float = 65.0,
    top_k: int = 5,
) -> dict[str, Any]:
    if not segments:
        return {"candidates": []}

    candidates: list[dict[str, Any]] = []
    n = len(segments)
    for i in range(n):
        start_sec = float(segments[i]["startSec"])
        for j in range(i, n):
            end_sec = float(segments[j]["endSec"])
            dur = end_sec - start_sec
            if dur < min_duration_sec:
                continue
            if dur > max_duration_sec:
                break

            window_segs = segments[i : j + 1]
            full_text = " ".join(s.get("text", "").strip() for s in window_segs).strip()
            opening_text = window_segs[0].get("text", "").lower()
            words = _tokenize(full_text)
            if len(words) < 15:
                continue

            wps = len(words) / max(1.0, dur)
            # Sweet spot for energetic short-form speech: ~2.4 - 4.0 words/sec
            pace_score = min(1.0, wps / 3.2) * 30.0

            hook_hits = sum(1 for hw in HOOK_WORDS if hw in opening_text)
            has_question = "?" in window_segs[0].get("text", "")
            has_exclamation = "!" in full_text
            hook_score = min(35.0, hook_hits * 12.0 + (15.0 if has_question else 0.0) + (8.0 if has_exclamation else 0.0))

            # Completeness bonus if ending on sentence punctuation
            ends_cleanly = full_text.endswith((".", "!", "?"))
            ending_bonus = 15.0 if ends_cleanly else 4.0

            # Optimal duration ~30-45s
            dur_center_score = max(0.0, 20.0 - abs(dur - 38.0) * 0.6)

            total_score = round(min(100.0, pace_score + hook_score + ending_bonus + dur_center_score), 1)
            reasons = []
            if hook_hits > 0 or has_question:
                reasons.append("Strong opening hook")
            if wps >= 2.2:
                reasons.append(f"High speech energy ({wps:.1f} w/s)")
            if ends_cleanly:
                reasons.append("Clean narrative ending")

            candidates.append(
                {
                    "startSec": round(start_sec, 3),
                    "endSec": round(end_sec, 3),
                    "durationSec": round(dur, 2),
                    "score": total_score,
                    "wordsPerSec": round(wps, 2),
                    "reasons": reasons,
                    "openingHook": window_segs[0].get("text", "").strip(),
                    "transcript": full_text,
                }
            )

    # Non-maximum suppression: keep top_k non-overlapping candidates (max 35% IoU)
    candidates.sort(key=lambda c: c["score"], reverse=True)
    selected: list[dict[str, Any]] = []
    for cand in candidates:
        overlaps = False
        for prev in selected:
            inter = max(0.0, min(cand["endSec"], prev["endSec"]) - max(cand["startSec"], prev["startSec"]))
            union = max(cand["endSec"], prev["endSec"]) - min(cand["startSec"], prev["startSec"])
            if union > 0 and (inter / union) > 0.35:
                overlaps = True
                break
        if not overlaps:
            selected.append(cand)
            if len(selected) >= top_k:
                break

    return {"candidateCount": len(selected), "candidates": selected}


DEFAULT_FILLERS = {
    "ee", "eee", "éé", "ééé", "ha", "haa", "hã", "hãã", "ah", "ahh", "uh", "uhh",
    "um", "umm", "erm", "hum", "hm", "hmm", "tipo", "né", "ne", "entao",
}


def detect_filler_words(
    words: list[dict[str, Any]],
    custom_fillers: list[str] | None = None,
    duration_sec: float | None = None,
    padding_sec: float = 0.03,
) -> dict[str, Any]:
    filler_set = set(DEFAULT_FILLERS)
    if custom_fillers:
        for f in custom_fillers:
            filler_set.update(_tokenize(f))

    fillers: list[dict[str, Any]] = []
    cut_ranges: list[dict[str, float]] = []
    max_end = float(duration_sec) if duration_sec else (float(words[-1]["endSec"]) if words else 0.0)

    for w in words:
        raw = str(w.get("word", "")).strip()
        toks = _tokenize(raw)
        if not toks:
            continue
        tok = toks[0]
        is_elongated = bool(re.match(r"^(é+|a+|h[aã]+|u+[hm]*|e+h*)$", tok) and len(tok) >= 2)
        if tok in filler_set or is_elongated:
            s_sec = max(0.0, float(w["startSec"]) + padding_sec)
            e_sec = min(max_end, float(w["endSec"]) - padding_sec)
            if e_sec <= s_sec:
                s_sec = float(w["startSec"])
                e_sec = float(w["endSec"])
            fillers.append({"word": raw, "startSec": round(s_sec, 3), "endSec": round(e_sec, 3)})
            cut_ranges.append({"startSec": round(s_sec, 3), "endSec": round(e_sec, 3)})

    # Build inverse keepRanges if we have positive duration
    keep_ranges: list[dict[str, float]] = []
    if max_end > 0.0:
        cursor = 0.0
        for cut in sorted(cut_ranges, key=lambda c: c["startSec"]):
            if cut["startSec"] > cursor + 0.04:
                keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(cut["startSec"], 3)})
            cursor = max(cursor, cut["endSec"])
        if max_end > cursor + 0.04:
            keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(max_end, 3)})

    return {
        "fillerCount": len(fillers),
        "fillers": fillers,
        "cutRanges": cut_ranges,
        "keepRanges": keep_ranges,
        "removedSeconds": round(sum(c["endSec"] - c["startSec"] for c in cut_ranges), 3),
    }


def build_stringout_plan(
    segments: list[dict[str, Any]],
    topic_keywords: list[str] | None = None,
    target_duration_sec: float = 90.0,
    hook_range: dict[str, float] | None = None,
    exclude_ranges: list[dict[str, float]] | None = None,
    ordered_ranges: list[dict[str, float]] | None = None,
) -> dict[str, Any]:
    if not segments and not ordered_ranges:
        return {"selectedCount": 0, "totalDurationSec": 0.0, "keepRanges": [], "selectedSegments": []}

    def _is_excluded(s0: float, e0: float) -> bool:
        for ex in exclude_ranges or []:
            ex0, ex1 = float(ex["startSec"]), float(ex["endSec"])
            mid = (s0 + e0) * 0.5
            if ex0 <= mid <= ex1:
                return True
        return False

    if ordered_ranges:
        keep_ranges: list[dict[str, float]] = []
        selected_segs: list[dict[str, Any]] = []
        sequence_items = ([hook_range] if hook_range else []) + list(ordered_ranges)
        for idx, rng in enumerate(sequence_items):
            s0 = round(max(0.0, float(rng["startSec"])), 3)
            e0 = round(max(s0 + 0.1, float(rng["endSec"])), 3)
            keep_ranges.append({"startSec": s0, "endSec": e0})
            selected_segs.append({
                "startSec": s0,
                "endSec": e0,
                "score": 10.0 if (hook_range and idx == 0) else 5.0,
                "text": f"Custom segment {s0}s -> {e0}s",
            })
        return {
            "selectedCount": len(selected_segs),
            "totalDurationSec": round(sum(r["endSec"] - r["startSec"] for r in keep_ranges), 3),
            "keepRanges": keep_ranges,
            "selectedSegments": selected_segs,
        }

    if exclude_ranges and not topic_keywords:
        chosen_segs = []
        total_dur = 0.0
        for seg in segments:
            s0 = round(float(seg["startSec"]), 3)
            e0 = round(float(seg["endSec"]), 3)
            dur = e0 - s0
            if dur < 0.3 or _is_excluded(s0, e0):
                continue
            if total_dur + dur > target_duration_sec and chosen_segs:
                break
            chosen_segs.append((0, 1.0, seg))
            total_dur += dur
    else:
        kw_set = {k.lower() for k in (topic_keywords or []) if k.strip()}
        scored: list[tuple[int, float, dict[str, Any]]] = []
        for idx, seg in enumerate(segments):
            s0 = float(seg["startSec"])
            e0 = float(seg["endSec"])
            if _is_excluded(s0, e0):
                continue
            txt = seg.get("text", "").strip()
            toks = set(_tokenize(txt))
            dur = max(0.1, e0 - s0)
            kw_hits = len(toks & kw_set) if kw_set else 0
            density = min(1.0, len(toks) / max(1.0, dur * 3.0))
            punct_bonus = 0.4 if txt.endswith((".", "!", "?")) else 0.0
            score = kw_hits * 3.0 + density + punct_bonus
            scored.append((idx, score, seg))

        # Pick highest-scoring segments until target_duration_sec, then sort chronologically
        ranked = sorted(scored, key=lambda item: item[1], reverse=True)
        chosen_segs = []
        total_dur = 0.0
        for item in ranked:
            seg = item[2]
            dur = max(0.0, float(seg["endSec"]) - float(seg["startSec"]))
            if dur < 0.5:
                continue
            if chosen_segs and total_dur + dur > target_duration_sec:
                continue
            chosen_segs.append(item)
            total_dur += dur
            if total_dur >= target_duration_sec * 0.95:
                break
        chosen_segs.sort(key=lambda item: item[0])

    # Build keepRanges, prepending hookRange at index 0 (out-of-order opening hook) if requested
    keep_ranges = []
    selected_segs = []
    if hook_range:
        hs = round(max(0.0, float(hook_range["startSec"])), 3)
        he = round(max(hs + 0.2, float(hook_range["endSec"])), 3)
        keep_ranges.append({"startSec": hs, "endSec": he})
        selected_segs.append({"startSec": hs, "endSec": he, "score": 10.0, "text": "[HOOK] Opening segment"})

    for _, sc, seg in chosen_segs:
        s0, e0 = round(float(seg["startSec"]), 3), round(float(seg["endSec"]), 3)
        if hook_range and abs(s0 - float(hook_range["startSec"])) < 0.3 and abs(e0 - float(hook_range["endSec"])) < 0.3:
            continue
        selected_segs.append({"startSec": s0, "endSec": e0, "score": round(sc, 2), "text": seg.get("text", "").strip()})
        # Do not merge hook boundary into chronological block if hook came from later in the video
        prev_is_hook = bool(hook_range and len(keep_ranges) == 1)
        if keep_ranges and not prev_is_hook and s0 - keep_ranges[-1]["endSec"] <= 0.35 and s0 >= keep_ranges[-1]["endSec"]:
            keep_ranges[-1]["endSec"] = e0
        else:
            keep_ranges.append({"startSec": s0, "endSec": e0})

    return {
        "selectedCount": len(selected_segs),
        "totalDurationSec": round(sum(r["endSec"] - r["startSec"] for r in keep_ranges), 3),
        "keepRanges": keep_ranges,
        "selectedSegments": selected_segs,
    }

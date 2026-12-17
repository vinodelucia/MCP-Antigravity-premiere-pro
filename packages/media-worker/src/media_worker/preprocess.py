"""Auto-briefing pre-processor: technical probe, loudness, silences, topic sample, and cached results."""

from __future__ import annotations

import json
import os
import re
from collections import Counter
from pathlib import Path
from typing import Any

from .audio_analysis import analyze_loudness, detect_silences
from .cache import cache_get, file_fingerprint, get_artifacts_dir
from .ffmpeg_utils import probe_media
from .hardware import detect_hardware_profile
from .transcribe import _decode_audio_16k_float32, _run_whisper_on_audio, load_transcript_file

STOPWORDS_PT_EN = {
    "para", "como", "mais", "muito", "isso", "aqui", "entao", "então", "gente", "voce", "você",
    "sobre", "quando", "porque", "porquê", "essa", "esse", "esta", "este", "pela", "pelo",
    "onde", "pode", "fazer", "vai", "vamos", "estar", "ter", "tudo", "nada", "nosso", "nossa",
    "that", "this", "with", "from", "have", "what", "when", "where", "your", "about", "there",
}


def _extract_keywords(text: str, top_n: int = 8) -> list[str]:
    tokens = re.findall(r"[a-zà-ÿ]{4,}", text.lower())
    filtered = [t for t in tokens if t not in STOPWORDS_PT_EN]
    return [w for w, _ in Counter(filtered).most_common(top_n)]


def preprocess_video(
    file_path: str,
    sequence_meta: dict[str, Any] | None = None,
    include_topic_sample: bool = True,
    max_sample_sec: float = 24.0,
    language: str | None = None,
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    out_dir = get_artifacts_dir() / "preprocess"
    out_dir.mkdir(parents=True, exist_ok=True)
    fp = file_fingerprint(file_path)
    out_path = out_dir / f"preprocess_{fp}.json"

    if out_path.exists():
        try:
            cached = json.loads(out_path.read_text(encoding="utf-8"))
            cached["fromCache"] = True
            return cached
        except Exception:
            pass

    hw = detect_hardware_profile()
    probe = probe_media(file_path)
    duration = float(probe.get("durationSec") or 0.0)
    has_audio = bool(probe.get("audio"))

    loudness = analyze_loudness(file_path, target_lufs=-14.0) if has_audio else None
    silences = (
        detect_silences(file_path, threshold_db=-35.0, min_silence_sec=0.45)
        if has_audio
        else {"silences": [], "keepRanges": [], "removedSeconds": 0.0}
    )

    # Check if full transcript is already cached on disk (0 extra compute!)
    topic_info: dict[str, Any] = {
        "source": "none",
        "language": language or "unknown",
        "excerpt": "",
        "keywords": [],
    }
    cached_tr = cache_get("whisper", file_path, {"model_size": "small", "language": language or "auto"})
    if cached_tr and cached_tr.get("transcriptPath") and Path(cached_tr["transcriptPath"]).exists():
        tr_data = load_transcript_file(cached_tr["transcriptPath"])
        full_txt = " ".join(s.get("text", "") for s in tr_data.get("segments", []))
        topic_info = {
            "source": "cached_transcript",
            "transcriptPath": cached_tr["transcriptPath"],
            "language": tr_data.get("language"),
            "excerpt": (full_txt[:360] + "...") if len(full_txt) > 360 else full_txt,
            "keywords": _extract_keywords(full_txt),
        }
    elif include_topic_sample and has_audio and duration > 0.5:
        model_size = hw["recommendations"]["defaultWhisperModel"]
        per_slice = min(8.0, max(3.0, max_sample_sec / 3.0))
        sample_points = [0.0]
        if duration > 40.0:
            sample_points.extend([duration * 0.35, duration * 0.70])
        elif duration > 12.0:
            sample_points.append(duration * 0.5)

        excerpts: list[str] = []
        detected_lang = language or "unknown"
        for pt in sample_points:
            try:
                audio = _decode_audio_16k_float32(file_path, start_sec=pt, duration_sec=min(per_slice, max(1.0, duration - pt)))
                segs, info, _, _ = _run_whisper_on_audio(audio, model_size, language, "auto")
                if getattr(info, "language", None):
                    detected_lang = info.language
                txt = " ".join(s.text.strip() for s in segs).strip()
                if txt:
                    excerpts.append(txt)
            except Exception:
                break

        combined = " ... ".join(excerpts).strip()
        topic_info = {
            "source": f"fast_sample_{len(sample_points)}pt",
            "language": detected_lang,
            "excerpt": (combined[:360] + "...") if len(combined) > 360 else combined,
            "keywords": _extract_keywords(combined),
        }

    # Check alignment against active sequence metadata
    warnings: list[str] = []
    v_info = probe.get("video") or {}
    if sequence_meta:
        seq_w = sequence_meta.get("width")
        seq_h = sequence_meta.get("height")
        seq_fps = sequence_meta.get("fps")
        if seq_w and seq_h and v_info.get("width") and v_info.get("height"):
            if (seq_w != v_info["width"]) or (seq_h != v_info["height"]):
                warnings.append(
                    f"Resolução da mídia ({v_info['width']}x{v_info['height']}) difere da sequência ({seq_w}x{seq_h})."
                )
        if seq_fps and v_info.get("fps") and abs(float(seq_fps) - float(v_info["fps"])) > 0.5:
            warnings.append(
                f"FPS da mídia ({v_info['fps']}) difere da sequência ({seq_fps})."
            )

    if loudness and abs(loudness["recommendedGainDb"]) >= 2.0:
        warnings.append(
            f"Áudio em {loudness['integratedLufs']} LUFS (ajuste recomendado: {loudness['recommendedGainDb']:+.1f} dB para -14 LUFS)."
        )

    recommendations = []
    if silences["removedSeconds"] >= 3.0:
        recommendations.append(
            f"AutoSilence pode economizar ~{silences['removedSeconds']:.1f}s ({len(silences['silences'])} pausas já mapeadas)."
        )
    if v_info.get("width", 0) > v_info.get("height", 0):
        recommendations.append("Mídia 16:9 pronta para Smart Reframe 9:16/1:1 quando quiser gerar cortes sociais.")
    if loudness:
        recommendations.append(f"Normalização recomendada para -14 LUFS: {loudness['recommendedGainDb']:+.2f} dB.")

    payload = {
        "filePath": file_path,
        "preprocessPath": str(out_path),
        "fromCache": False,
        "hardwareTier": hw["hardwareTier"],
        "probe": probe,
        "loudness": loudness,
        "silencesSummary": {
            "silenceCount": len(silences.get("silences", [])),
            "keepRangeCount": len(silences.get("keepRanges", [])),
            "removedSeconds": silences.get("removedSeconds", 0.0),
        },
        "keepRanges": silences.get("keepRanges", []),
        "topic": topic_info,
        "warnings": warnings,
        "recommendedActions": recommendations,
    }

    tmp = out_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(out_path)
    return payload

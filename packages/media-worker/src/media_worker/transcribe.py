"""Whisper transcription powered by faster-whisper (CUDA float16 on RTX 3060 with CPU int8 fallback)."""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import tempfile
import unicodedata
import wave
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import numpy as np

from .cache import cache_get, cache_set, file_fingerprint, get_artifacts_dir
from .ffmpeg_utils import extract_wav_16k_mono

_MODEL_CACHE: dict[tuple[str, str, str], Any] = {}
_CUDA_DLLS_REGISTERED = False


def _register_nvidia_dlls() -> None:
    global _CUDA_DLLS_REGISTERED
    if _CUDA_DLLS_REGISTERED:
        return
    _CUDA_DLLS_REGISTERED = True
    try:
        import nvidia

        for base in getattr(nvidia, "__path__", []):
            for bin_dir in pathlib.Path(base).rglob("bin"):
                if bin_dir.is_dir():
                    if hasattr(os, "add_dll_directory"):
                        os.add_dll_directory(str(bin_dir))
                    os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def _format_srt_ts(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    ms = ms_total % 1000
    s_total = ms_total // 1000
    s = s_total % 60
    m_total = s_total // 60
    m = m_total % 60
    h = m_total // 60
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _segments_to_srt(segments: list[dict[str, Any]]) -> str:
    lines: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        lines.append(str(idx))
        lines.append(f"{_format_srt_ts(seg['startSec'])} --> {_format_srt_ts(seg['endSec'])}")
        lines.append(seg["text"].strip())
        lines.append("")
    return "\n".join(lines)


def _decode_audio_16k_float32(file_path: str, start_sec: float | None = None, duration_sec: float | None = None) -> np.ndarray:
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "transcribe_16k.wav")
        if start_sec is None or duration_sec is None:
            extract_wav_16k_mono(file_path, wav_path)
        else:
            import subprocess
            from .ffmpeg_utils import ensure_ffmpeg

            ffmpeg, _ = ensure_ffmpeg()
            proc = subprocess.run(
                [
                    ffmpeg,
                    "-y",
                    "-ss",
                    f"{max(0.0, start_sec):.3f}",
                    "-t",
                    f"{max(0.5, duration_sec):.3f}",
                    "-i",
                    file_path,
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "-acodec",
                    "pcm_s16le",
                    wav_path,
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"Audio slice extraction failed: {proc.stderr.strip()}")
        with wave.open(wav_path, "rb") as wf:
            raw = wf.readframes(wf.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def _load_whisper_model(model_size: str, dev: str, compute: str) -> Any:
    _register_nvidia_dlls()
    from faster_whisper import WhisperModel

    key = (model_size, dev, compute)
    if key in _MODEL_CACHE:
        return _MODEL_CACHE[key]
    model = WhisperModel(model_size, device=dev, compute_type=compute)
    _MODEL_CACHE[key] = model
    return model


def _run_whisper_on_audio(
    audio: np.ndarray,
    model_size: str,
    language: str | None,
    device: str = "auto",
    initial_prompt: str | None = None,
) -> tuple[list[Any], Any, str, str]:
    candidates = (
        [("cuda", "float16"), ("cpu", "int8")]
        if device == "auto"
        else [(device, "float16" if device == "cuda" else "int8")]
    )

    last_err: Exception | None = None
    for dev, compute in candidates:
        try:
            model = _load_whisper_model(model_size, dev, compute)
            transcribe_kwargs: dict[str, Any] = {
                "language": language,
                "word_timestamps": True,
                "vad_filter": True,
            }
            if initial_prompt and initial_prompt.strip():
                transcribe_kwargs["initial_prompt"] = initial_prompt.strip()
            seg_iter, info = model.transcribe(audio, **transcribe_kwargs)
            return list(seg_iter), info, dev, compute
        except Exception as exc:
            last_err = exc
            if device != "auto":
                raise

    raise RuntimeError(f"Failed to transcribe audio with faster-whisper '{model_size}': {last_err}")


def _persist_transcript_files(
    file_path: str, model_size: str, language: str, full_payload: dict[str, Any], prompt_tag: str = ""
) -> tuple[str, str]:
    out_dir = get_artifacts_dir() / "transcripts"
    out_dir.mkdir(parents=True, exist_ok=True)
    fp = file_fingerprint(file_path)
    p_hash = hashlib.sha256(f"{model_size}|{language}|{prompt_tag}".encode("utf-8")).hexdigest()[:10]
    json_path = out_dir / f"transcript_{fp}_{p_hash}.json"
    srt_path = out_dir / f"transcript_{fp}_{p_hash}.srt"
    json_path.write_text(json.dumps(full_payload, ensure_ascii=False), encoding="utf-8")
    srt_path.write_text(full_payload.get("srt", ""), encoding="utf-8")
    return str(json_path), str(srt_path)


def load_transcript_file(transcript_path: str) -> dict[str, Any]:
    p = Path(transcript_path)
    if not p.exists():
        raise FileNotFoundError(f"Transcript file not found: {transcript_path}")
    return json.loads(p.read_text(encoding="utf-8"))


def _format_compact_response(
    full_payload: dict[str, Any],
    transcript_path: str,
    srt_path: str,
    include_segments: bool,
    include_words: bool,
    include_srt: bool,
) -> dict[str, Any]:
    segments = full_payload.get("segments", [])
    words = full_payload.get("words", [])
    full_text = " ".join(s.get("text", "").strip() for s in segments).strip()
    preview = (full_text[:280] + "...") if len(full_text) > 280 else full_text

    out: dict[str, Any] = {
        "filePath": full_payload["filePath"],
        "transcriptPath": transcript_path,
        "srtPath": srt_path,
        "language": full_payload.get("language"),
        "languageProbability": full_payload.get("languageProbability"),
        "durationSec": full_payload.get("durationSec"),
        "device": full_payload.get("device"),
        "computeType": full_payload.get("computeType"),
        "modelSize": full_payload.get("modelSize"),
        "fromCache": full_payload.get("fromCache", False),
        "segmentCount": len(segments),
        "wordCount": len(words),
        "previewText": preview,
    }
    if include_segments:
        out["segments"] = segments
    if include_words:
        out["words"] = words
    if include_srt:
        out["srt"] = full_payload.get("srt", "")
    return out


def transcribe_media(
    file_path: str,
    model_size: str = "small",
    language: str | None = None,
    device: str = "auto",
    use_cache: bool = True,
    include_segments: bool = False,
    include_words: bool = False,
    include_srt: bool = False,
    initial_prompt: str | None = None,
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    prompt_clean = (initial_prompt or "").strip()
    cache_params = {"model_size": model_size, "language": language or "auto", "initial_prompt": prompt_clean}
    if use_cache:
        cached = cache_get("whisper", file_path, cache_params)
        if cached is not None:
            cached["fromCache"] = True
            t_path = cached.get("transcriptPath")
            s_path = cached.get("srtPath")
            if not t_path or not Path(t_path).exists() or not s_path or not Path(s_path).exists():
                t_path, s_path = _persist_transcript_files(
                    file_path, model_size, language or "auto", cached, prompt_clean
                )
            return _format_compact_response(
                cached, t_path, s_path, include_segments, include_words, include_srt
            )

    audio = _decode_audio_16k_float32(file_path)
    raw_segments, info, used_device, used_compute = _run_whisper_on_audio(
        audio, model_size, language, device, initial_prompt=prompt_clean or None
    )

    segments: list[dict[str, Any]] = []
    all_words: list[dict[str, Any]] = []
    for seg in raw_segments:
        words = []
        for w in getattr(seg, "words", None) or []:
            w_entry = {
                "word": w.word.strip(),
                "startSec": round(float(w.start), 3),
                "endSec": round(float(w.end), 3),
                "probability": round(float(getattr(w, "probability", 1.0)), 3),
            }
            words.append(w_entry)
            all_words.append(w_entry)
        segments.append(
            {
                "id": int(seg.id),
                "startSec": round(float(seg.start), 3),
                "endSec": round(float(seg.end), 3),
                "text": seg.text.strip(),
                "words": words,
            }
        )

    full_payload = {
        "filePath": file_path,
        "language": getattr(info, "language", language or "unknown"),
        "languageProbability": round(float(getattr(info, "language_probability", 1.0)), 3),
        "durationSec": round(float(getattr(info, "duration", 0.0)), 3),
        "device": used_device,
        "computeType": used_compute,
        "modelSize": model_size,
        "fromCache": False,
        "segments": segments,
        "words": all_words,
        "srt": _segments_to_srt(segments),
    }

    t_path, s_path = _persist_transcript_files(
        file_path, model_size, language or "auto", full_payload, prompt_clean
    )
    full_payload["transcriptPath"] = t_path
    full_payload["srtPath"] = s_path

    if use_cache:
        cache_set("whisper", file_path, cache_params, full_payload)

    return _format_compact_response(
        full_payload, t_path, s_path, include_segments, include_words, include_srt
    )


def _norm_tokens(text: str) -> list[str]:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    ascii_folded = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.findall(r"[a-z0-9]+", ascii_folded)


def _match_phrase_in_words(
    words: list[dict[str, Any]], phrase: str, approx_sec: float, mode: str
) -> dict[str, Any]:
    target_tokens = _norm_tokens(phrase)
    if not words:
        raise RuntimeError(f"No transcribed speech found near {approx_sec}s for '{phrase}'.")
    if not target_tokens:
        raise ValueError("Target phrase cannot be empty.")

    win_len = len(target_tokens)
    target_joined = " ".join(target_tokens)
    best_score = -1.0
    best_span: tuple[int, int] = (0, 0)

    # Search variable window lengths around target token count
    min_w = max(1, win_len - 1)
    max_w = min(len(words), win_len + 2)
    for size in range(min_w, max_w + 1):
        for i in range(0, len(words) - size + 1):
            cand_tokens = [t for w in words[i : i + size] for t in _norm_tokens(w["word"])]
            if not cand_tokens:
                continue
            cand_joined = " ".join(cand_tokens)
            seq_ratio = SequenceMatcher(None, target_joined, cand_joined).ratio()
            overlap = len(set(target_tokens) & set(cand_tokens)) / float(len(set(target_tokens)))
            mid_t = (words[i]["startSec"] + words[i + size - 1]["endSec"]) * 0.5
            dist_penalty = min(0.15, abs(mid_t - approx_sec) * 0.005)
            score = 0.65 * seq_ratio + 0.35 * overlap - dist_penalty
            if score > best_score:
                best_score = score
                best_span = (i, i + size - 1)

    i0, i1 = best_span
    matched_words = words[i0 : i1 + 1]
    phrase_start = float(matched_words[0]["startSec"])
    phrase_end = float(matched_words[-1]["endSec"])

    if mode == "start":
        prev_end = float(words[i0 - 1]["endSec"]) if i0 > 0 else max(0.0, phrase_start - 0.3)
        gap = phrase_start - prev_end
        cut_sec = round(prev_end + gap * 0.5, 3) if gap > 0.04 else round(max(0.0, phrase_start - 0.12), 3)
    else:
        next_start = float(words[i1 + 1]["startSec"]) if i1 + 1 < len(words) else phrase_end + 0.6
        gap = next_start - phrase_end
        cut_sec = round(phrase_end + min(0.38, gap * 0.45), 3) if gap > 0.04 else round(phrase_end + 0.18, 3)

    return {
        "cutSec": cut_sec,
        "phraseStartSec": round(phrase_start, 3),
        "phraseEndSec": round(phrase_end, 3),
        "matchedText": " ".join(w["word"] for w in matched_words),
        "confidence": round(max(0.0, min(1.0, best_score)), 3),
    }


def find_phrase_boundaries(
    file_path: str,
    approx_start_sec: float,
    start_phrase: str,
    approx_end_sec: float,
    end_phrase: str,
    window_padding_sec: float = 18.0,
    language: str | None = "pt",
    model_size: str = "small",
    initial_prompt: str | None = None,
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    def transcribe_slice(center_sec: float) -> tuple[list[dict[str, Any]], str]:
        slice_start = max(0.0, float(center_sec) - window_padding_sec)
        slice_dur = window_padding_sec * 2.0
        audio = _decode_audio_16k_float32(file_path, start_sec=slice_start, duration_sec=slice_dur)
        raw_segs, _info, dev, _comp = _run_whisper_on_audio(
            audio, model_size, language, "auto", initial_prompt=initial_prompt
        )
        words_out: list[dict[str, Any]] = []
        for seg in raw_segs:
            for w in getattr(seg, "words", None) or []:
                words_out.append(
                    {
                        "word": w.word.strip(),
                        "startSec": round(slice_start + float(w.start), 3),
                        "endSec": round(slice_start + float(w.end), 3),
                    }
                )
        return words_out, dev

    start_words, dev1 = transcribe_slice(approx_start_sec)
    end_words, dev2 = transcribe_slice(approx_end_sec)

    start_match = _match_phrase_in_words(start_words, start_phrase, approx_start_sec, "start")
    end_match = _match_phrase_in_words(end_words, end_phrase, approx_end_sec, "end")

    if end_match["cutSec"] <= start_match["cutSec"]:
        raise RuntimeError(
            f"Matched endSec ({end_match['cutSec']}) <= startSec ({start_match['cutSec']}). Check phrases or approximate times."
        )

    return {
        "filePath": file_path,
        "device": dev1 or dev2,
        "startSec": start_match["cutSec"],
        "endSec": end_match["cutSec"],
        "durationSec": round(end_match["cutSec"] - start_match["cutSec"], 3),
        "startMatch": start_match,
        "endMatch": end_match,
    }

"""Audio analysis: AutoSilence, EBU R128 loudness, onset beat detection, and AutoPodcast speaker switching."""

from __future__ import annotations

import os
import re
import tempfile
import wave
from typing import Any

import numpy as np
from scipy.signal import correlate, correlation_lags, find_peaks

from .ffmpeg_utils import _run, ensure_ffmpeg, extract_wav_16k_mono, parse_ebur128_summary, probe_media


def _window_seek_args(start_sec: float | None, end_sec: float | None) -> list[str]:
    args: list[str] = []
    if start_sec is not None and start_sec > 0:
        args.extend(["-ss", f"{float(start_sec):.3f}"])
    if end_sec is not None and end_sec > 0:
        args.extend(["-to", f"{float(end_sec):.3f}"])
    return args


def detect_silences(
    file_path: str,
    threshold_db: float = -35.0,
    min_silence_sec: float = 0.45,
    padding_before_sec: float = 0.08,
    padding_after_sec: float = 0.08,
    start_sec: float | None = None,
    end_sec: float | None = None,
) -> dict[str, Any]:
    ffmpeg, _ = ensure_ffmpeg()
    info = probe_media(file_path)
    full_duration = float(info["durationSec"])
    win_start = max(0.0, float(start_sec)) if start_sec is not None else 0.0
    win_end = min(full_duration, float(end_sec)) if end_sec is not None else full_duration
    duration = max(0.0, win_end - win_start)

    seek_args = _window_seek_args(start_sec, end_sec)
    proc = _run(
        [
            ffmpeg,
            "-hide_banner",
            *seek_args,
            "-i",
            file_path,
            "-af",
            f"silencedetect=noise={threshold_db}dB:d={min_silence_sec}",
            "-f",
            "null",
            "-",
        ]
    )
    if proc.returncode != 0 and "silence_start" not in proc.stderr and "silence_end" not in proc.stderr:
        # Still allow clean media with zero silences; only raise if ffmpeg truly failed
        if not info.get("audio"):
            raise RuntimeError("Media has no audio stream for silence detection.")

    silences: list[dict[str, float]] = []
    cur_start: float | None = None
    for line in proc.stderr.splitlines():
        ms = re.search(r"silence_start:\s*(-?\d+(?:\.\d+)?)", line)
        if ms:
            cur_start = max(0.0, float(ms.group(1)))
            continue
        me = re.search(r"silence_end:\s*(-?\d+(?:\.\d+)?)\s*\|\s*silence_duration:\s*(\d+(?:\.\d+)?)", line)
        if me:
            end_val = min(duration, float(me.group(1)))
            start_val = cur_start if cur_start is not None else max(0.0, end_val - float(me.group(2)))
            silences.append(
                {
                    "startSec": round(start_val, 3),
                    "endSec": round(end_val, 3),
                    "durationSec": round(max(0.0, end_val - start_val), 3),
                }
            )
            cur_start = None

    if cur_start is not None and duration > cur_start:
        silences.append(
            {
                "startSec": round(cur_start, 3),
                "endSec": round(duration, 3),
                "durationSec": round(duration - cur_start, 3),
            }
        )

    # Convert silences into padded keep ranges
    keep_ranges: list[dict[str, float]] = []
    cursor = 0.0
    for s in silences:
        cut_start = min(duration, s["startSec"] + padding_before_sec)
        cut_end = max(0.0, s["endSec"] - padding_after_sec)
        if cut_end <= cut_start:
            continue
        if cut_start > cursor + 0.02:
            keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(cut_start, 3)})
        cursor = max(cursor, cut_end)

    if duration > cursor + 0.02:
        keep_ranges.append({"startSec": round(cursor, 3), "endSec": round(duration, 3)})

    # Merge tiny gaps (<0.05s)
    merged: list[dict[str, float]] = []
    for rng in keep_ranges:
        if merged and rng["startSec"] - merged[-1]["endSec"] < 0.05:
            merged[-1]["endSec"] = rng["endSec"]
        else:
            merged.append(rng)

    kept_total = sum(r["endSec"] - r["startSec"] for r in merged)
    return {
        "filePath": file_path,
        "durationSec": round(duration, 3),
        "thresholdDb": threshold_db,
        "minSilenceSec": min_silence_sec,
        "silences": silences,
        "keepRanges": merged,
        "removedSeconds": round(max(0.0, duration - kept_total), 3),
    }


def analyze_loudness(
    file_path: str,
    target_lufs: float = -14.0,
    start_sec: float | None = None,
    end_sec: float | None = None,
) -> dict[str, Any]:
    ffmpeg, _ = ensure_ffmpeg()
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    seek_args = _window_seek_args(start_sec, end_sec)
    proc = _run(
        [
            ffmpeg,
            "-hide_banner",
            *seek_args,
            "-i",
            file_path,
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ]
    )
    summary = parse_ebur128_summary(proc.stderr)
    recommended_gain = round(target_lufs - summary["integratedLufs"], 2)
    return {
        "filePath": file_path,
        "targetLufs": target_lufs,
        "integratedLufs": summary["integratedLufs"],
        "loudnessRangeLu": summary["loudnessRangeLu"],
        "truePeakDbtp": summary["truePeakDbtp"],
        "recommendedGainDb": recommended_gain,
    }


def _read_wav_float32(wav_path: str) -> tuple[np.ndarray, int]:
    with wave.open(wav_path, "rb") as wf:
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    return samples, sr


def detect_beats(file_path: str, min_bpm: float = 70.0, max_bpm: float = 175.0) -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "audio.wav")
        extract_wav_16k_mono(file_path, wav_path)
        samples, sr = _read_wav_float32(wav_path)

    if len(samples) < sr // 2:
        return {"filePath": file_path, "bpm": 0.0, "beats": []}

    hop = 256  # 16 ms frames at 16 kHz
    win = 1024
    hann = np.hanning(win).astype(np.float32)
    n_frames = 1 + max(0, (len(samples) - win) // hop)
    if n_frames < 8:
        return {"filePath": file_path, "bpm": 0.0, "beats": []}

    # Framed STFT magnitude & spectral flux onset strength
    frames = np.lib.stride_tricks.sliding_window_view(samples, win)[::hop][:n_frames]
    spec = np.abs(np.fft.rfft(frames * hann, axis=1))
    diff = np.maximum(0.0, spec[1:] - spec[:-1])
    flux = diff.mean(axis=1)
    flux = np.concatenate([[0.0], flux])

    # Normalize & smooth baseline
    if flux.max() > 0:
        flux = flux / (flux.max() + 1e-8)

    frame_rate = sr / hop
    min_dist_frames = max(1, int(frame_rate * (60.0 / max_bpm)))
    threshold = float(np.mean(flux) + 0.9 * np.std(flux))
    peaks, props = find_peaks(flux, height=max(0.12, threshold), distance=min_dist_frames, prominence=0.08)

    beats = [
        {"timeSec": round(float(p * hop / sr), 3), "strength": round(float(props["peak_heights"][i]), 3)}
        for i, p in enumerate(peaks)
    ]

    bpm = 0.0
    if len(beats) >= 2:
        intervals = np.diff([b["timeSec"] for b in beats])
        valid = intervals[(intervals >= 60.0 / max_bpm) & (intervals <= 60.0 / min_bpm)]
        if len(valid) > 0:
            bpm = round(float(60.0 / np.median(valid)), 1)

    return {
        "filePath": file_path,
        "bpm": bpm,
        "beatCount": len(beats),
        "beats": beats,
    }


def analyze_podcast_speakers(
    audio_paths: list[str],
    window_sec: float = 0.25,
    min_shot_sec: float = 2.0,
    switch_margin_db: float = 3.5,
) -> dict[str, Any]:
    if len(audio_paths) < 2:
        raise ValueError("AutoPodcast requires at least 2 speaker audio tracks.")

    tracks_rms: list[np.ndarray] = []
    min_len = None
    with tempfile.TemporaryDirectory() as tmp:
        for idx, p in enumerate(audio_paths):
            wav_path = os.path.join(tmp, f"spk_{idx}.wav")
            extract_wav_16k_mono(p, wav_path)
            samples, sr = _read_wav_float32(wav_path)
            win_samples = max(1, int(sr * window_sec))
            usable = (len(samples) // win_samples) * win_samples
            if usable == 0:
                rms = np.array([1e-6], dtype=np.float32)
            else:
                blocks = samples[:usable].reshape(-1, win_samples)
                rms = np.sqrt(np.mean(blocks**2, axis=1) + 1e-10)
            tracks_rms.append(rms)
            min_len = len(rms) if min_len is None else min(min_len, len(rms))

    assert min_len is not None
    mat = np.stack([r[:min_len] for r in tracks_rms], axis=0)  # (N_speakers, N_windows)
    db_mat = 20.0 * np.log10(mat + 1e-8)

    min_windows = max(1, int(round(min_shot_sec / window_sec)))
    active = int(np.argmax(db_mat[:, 0]))
    last_switch = 0
    segments: list[dict[str, Any]] = []
    seg_start = 0

    for w_idx in range(1, min_len):
        best = int(np.argmax(db_mat[:, w_idx]))
        if (
            best != active
            and (w_idx - last_switch) >= min_windows
            and (db_mat[best, w_idx] - db_mat[active, w_idx]) >= switch_margin_db
        ):
            segments.append(
                {
                    "speakerIndex": active,
                    "startSec": round(seg_start * window_sec, 3),
                    "endSec": round(w_idx * window_sec, 3),
                }
            )
            active = best
            seg_start = w_idx
            last_switch = w_idx

    segments.append(
        {
            "speakerIndex": active,
            "startSec": round(seg_start * window_sec, 3),
            "endSec": round(min_len * window_sec, 3),
        }
    )

    return {
        "speakerCount": len(audio_paths),
        "windowSec": window_sec,
        "minShotSec": min_shot_sec,
        "segments": segments,
    }


def sync_multicam_audio(audio_paths: list[str], max_offset_sec: float = 60.0) -> dict[str, Any]:
    """Synchronizes N camera/recorder audio tracks to track 0 via FFT envelope + waveform cross-correlation."""
    if len(audio_paths) < 2:
        raise ValueError("Multicam sync requires at least 2 audio/video files.")

    signals: list[np.ndarray] = []
    sr = 16000
    with tempfile.TemporaryDirectory() as tmp:
        for idx, p in enumerate(audio_paths):
            wav_path = os.path.join(tmp, f"sync_{idx}.wav")
            extract_wav_16k_mono(p, wav_path)
            s, cur_sr = _read_wav_float32(wav_path)
            sr = cur_sr
            # Zero-mean unit-variance normalization
            s = s - float(np.mean(s))
            std = float(np.std(s))
            if std > 1e-6:
                s = s / std
            signals.append(s)

    ref = signals[0]
    # Coarse 100 Hz envelope (10ms bins) + fine refinement at full 16kHz
    bin_size = max(1, sr // 100)
    ref_env = np.abs(ref[: (len(ref) // bin_size) * bin_size].reshape(-1, bin_size)).mean(axis=1)
    ref_env = ref_env - ref_env.mean()

    tracks_out: list[dict[str, Any]] = [
        {"trackIndex": 0, "filePath": audio_paths[0], "offsetSec": 0.0, "confidence": 1.0}
    ]
    max_env_lag = int(max_offset_sec * 100)

    for idx in range(1, len(signals)):
        sig = signals[idx]
        sig_env = np.abs(sig[: (len(sig) // bin_size) * bin_size].reshape(-1, bin_size)).mean(axis=1)
        sig_env = sig_env - sig_env.mean()
        corr = correlate(ref_env, sig_env, mode="full", method="fft")
        lags = correlation_lags(len(ref_env), len(sig_env), mode="full")
        mask = np.abs(lags) <= max_env_lag
        valid_corr = np.where(mask, corr, -np.inf)
        best_pos = int(np.argmax(valid_corr))
        lag_bins = int(lags[best_pos])
        offset_sec = round(lag_bins / 100.0, 3)

        denom = float(np.sqrt(np.sum(ref_env**2) * np.sum(sig_env**2)) + 1e-8)
        conf = round(max(0.0, min(1.0, float(corr[best_pos]) / denom)), 3)

        tracks_out.append(
            {
                "trackIndex": idx,
                "filePath": audio_paths[idx],
                "offsetSec": offset_sec,
                "confidence": conf,
            }
        )

    return {
        "referenceTrackIndex": 0,
        "maxOffsetSec": max_offset_sec,
        "tracks": tracks_out,
    }


def detect_black_frames(
    file_path: str, min_duration_sec: float = 0.05, pix_th: float = 0.10
) -> dict[str, Any]:
    ffmpeg, _ = ensure_ffmpeg()
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    proc = _run(
        [
            ffmpeg,
            "-hide_banner",
            "-i",
            file_path,
            "-vf",
            f"blackdetect=d={min_duration_sec}:pix_th={pix_th}",
            "-an",
            "-f",
            "null",
            "-",
        ]
    )
    intervals: list[dict[str, float]] = []
    for line in proc.stderr.splitlines():
        m = re.search(
            r"black_start:(-?\d+(?:\.\d+)?)\s+black_end:(-?\d+(?:\.\d+)?)\s+black_duration:(\d+(?:\.\d+)?)",
            line,
        )
        if m:
            intervals.append(
                {
                    "startSec": round(float(m.group(1)), 3),
                    "endSec": round(float(m.group(2)), 3),
                    "durationSec": round(float(m.group(3)), 3),
                }
            )
    return {
        "filePath": file_path,
        "blackSegmentCount": len(intervals),
        "blackSegments": intervals,
    }

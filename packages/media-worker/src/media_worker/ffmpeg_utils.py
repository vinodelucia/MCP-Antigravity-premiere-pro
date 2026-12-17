"""FFmpeg and FFprobe subprocess helpers for media probing, extraction, and alpha rendering."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any


def _run(cmd: list[str], timeout: int = 300) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        check=False,
    )


def ensure_ffmpeg() -> tuple[str, str]:
    ffmpeg = shutil.which("ffmpeg")
    ffprobe = shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        raise RuntimeError("ffmpeg and ffprobe must be installed and available in PATH.")
    return ffmpeg, ffprobe


def probe_media(file_path: str) -> dict[str, Any]:
    _, ffprobe = ensure_ffmpeg()
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    proc = _run(
        [
            ffprobe,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            file_path,
        ]
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {proc.stderr.strip()}")

    raw = json.loads(proc.stdout)
    streams = raw.get("streams", [])
    fmt = raw.get("format", {})
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    fps = 30.0
    if v_stream and v_stream.get("r_frame_rate"):
        num, _, den = str(v_stream["r_frame_rate"]).partition("/")
        try:
            fps = float(num) / float(den or 1.0)
        except ZeroDivisionError:
            fps = 30.0

    duration = float(fmt.get("duration") or (v_stream or {}).get("duration") or (a_stream or {}).get("duration") or 0.0)

    return {
        "path": file_path,
        "durationSec": duration,
        "formatName": fmt.get("format_name"),
        "bitrate": int(fmt["bit_rate"]) if fmt.get("bit_rate") else None,
        "video": {
            "codec": v_stream.get("codec_name"),
            "width": int(v_stream.get("width", 0)),
            "height": int(v_stream.get("height", 0)),
            "fps": round(fps, 4),
            "pixFmt": v_stream.get("pix_fmt"),
        }
        if v_stream
        else None,
        "audio": {
            "codec": a_stream.get("codec_name"),
            "sampleRate": int(a_stream.get("sample_rate", 0)),
            "channels": int(a_stream.get("channels", 0)),
        }
        if a_stream
        else None,
    }


def extract_wav_16k_mono(file_path: str, out_wav: str) -> str:
    ffmpeg, _ = ensure_ffmpeg()
    proc = _run(
        [
            ffmpeg,
            "-y",
            "-i",
            file_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-acodec",
            "pcm_s16le",
            out_wav,
        ]
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Audio extraction failed: {proc.stderr.strip()}")
    return out_wav


def escape_ffmpeg_filter_path(file_path: str) -> str:
    """Escapes a Windows or Unix path for FFmpeg libass filter syntax: ass='C\\:/foo/bar.ass'."""
    normalized = str(Path(file_path).resolve()).replace("\\", "/")
    normalized = normalized.replace(":", "\\:")
    normalized = normalized.replace("'", "\\'")
    return normalized


def render_ass_to_alpha_mov(
    ass_path: str,
    out_mov_path: str,
    width: int,
    height: int,
    fps: float,
    duration_sec: float,
) -> dict[str, Any]:
    ffmpeg, _ = ensure_ffmpeg()
    escaped_ass = escape_ffmpeg_filter_path(ass_path)
    dur = max(0.5, float(duration_sec))

    # Try Apple ProRes 4444 (yuva444p10le) first, fall back to QuickTime Animation RLE (argb)
    attempts = [
        {
            "codec": "prores_ks",
            "pix_fmt": "yuva444p10le",
            "vf": f"format=yuva444p10le,ass='{escaped_ass}'",
            "extra": ["-profile:v", "4", "-vendor", "apl0"],
        },
        {
            "codec": "qtrle",
            "pix_fmt": "argb",
            "vf": f"format=argb,ass='{escaped_ass}'",
            "extra": [],
        },
    ]

    last_err = ""
    for attempt in attempts:
        cmd = [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"color=c=black@0.0:s={width}x{height}:r={fps}:d={dur:.3f}",
            "-vf",
            attempt["vf"],
            "-c:v",
            attempt["codec"],
            *attempt["extra"],
            "-pix_fmt",
            attempt["pix_fmt"],
            "-an",
            out_mov_path,
        ]
        proc = _run(cmd, timeout=600)
        if proc.returncode == 0 and os.path.exists(out_mov_path):
            return {
                "outputPath": out_mov_path,
                "codec": attempt["codec"],
                "pixFmt": attempt["pix_fmt"],
                "width": width,
                "height": height,
                "fps": fps,
            }
        last_err = proc.stderr[-800:]

    raise RuntimeError(f"Failed to render transparent caption MOV: {last_err}")


def parse_ebur128_summary(stderr_text: str) -> dict[str, float]:
    integrated = -23.0
    lra = 0.0
    true_peak = -1.0

    # Parse Summary block at end of ffmpeg ebur128 output
    m_i = re.findall(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", stderr_text)
    if m_i:
        integrated = float(m_i[-1])
    m_lra = re.findall(r"LRA:\s*(-?\d+(?:\.\d+)?)\s*LU", stderr_text)
    if m_lra:
        lra = float(m_lra[-1])
    m_tp = re.findall(r"Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS", stderr_text)
    if m_tp:
        true_peak = float(m_tp[-1])

    return {
        "integratedLufs": integrated,
        "loudnessRangeLu": lra,
        "truePeakDbtp": true_peak,
    }

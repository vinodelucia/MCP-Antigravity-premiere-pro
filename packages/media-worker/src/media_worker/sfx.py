"""AutoSFX Engine: resolves local SFX library files or synthesizes clean subtle WAV effects via FFmpeg."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

from .cache import get_artifacts_dir
from .ffmpeg_utils import ensure_ffmpeg, probe_media

SFX_EXTENSIONS = {".wav", ".mp3", ".aif", ".aiff", ".m4a", ".ogg"}

SYNTH_SPECS: dict[str, tuple[str, str, float]] = {
    "whoosh": (
        "anoisesrc=color=pink:sample_rate=48000:duration=0.32",
        "bandpass=f=750:w=500,afade=t=in:d=0.14,afade=t=out:st=0.16:d=0.16,volume=0.35",
        0.32,
    ),
    "pop": (
        "sine=frequency=520:sample_rate=48000:duration=0.09",
        "afade=t=in:d=0.008,afade=t=out:st=0.02:d=0.07,volume=0.4",
        0.09,
    ),
    "subtle_click": (
        "sine=frequency=1400:sample_rate=48000:duration=0.05",
        "afade=t=out:st=0.01:d=0.04,volume=0.3",
        0.05,
    ),
    "riser": (
        "anoisesrc=color=pink:sample_rate=48000:duration=0.65",
        "bandpass=f=600:w=420,afade=t=in:d=0.55,afade=t=out:st=0.58:d=0.07,volume=0.32",
        0.65,
    ),
    "beep": (
        "sine=frequency=1000:sample_rate=48000:duration=0.35",
        "afade=t=in:d=0.01,afade=t=out:st=0.32:d=0.03,volume=0.38",
        0.35,
    ),
}


def _find_local_sfx(sfx_type: str, sfx_dirs: list[str] | None) -> str | None:
    dirs: list[str] = list(sfx_dirs or [])
    env_dirs = os.environ.get("PREMIERE_STUDIO_SFX_DIR", "")
    if env_dirs:
        dirs.extend([d.strip() for d in env_dirs.split(";") if d.strip()])

    needle = sfx_type.lower().replace("_", " ").strip()
    keywords = [k for k in needle.split() if k]
    for raw_dir in dirs:
        root = Path(raw_dir)
        if not root.exists() or not root.is_dir():
            continue
        for entry in root.rglob("*"):
            if not entry.is_file() or entry.suffix.lower() not in SFX_EXTENSIONS:
                continue
            hay = f"{entry.parent.name} {entry.stem}".lower().replace("_", " ").replace("-", " ")
            if all(kw in hay for kw in keywords):
                return str(entry.resolve())
    return None


def resolve_sfx_asset(sfx_type: str = "whoosh", sfx_dirs: list[str] | None = None) -> dict[str, Any]:
    normalized = sfx_type if sfx_type in SYNTH_SPECS else "whoosh"
    local_hit = _find_local_sfx(normalized, sfx_dirs)
    if local_hit:
        dur = 0.35
        try:
            dur = round(float(probe_media(local_hit).get("durationSec") or 0.35), 3)
        except Exception:
            pass
        return {
            "sfxType": normalized,
            "filePath": local_hit,
            "source": "local_library",
            "durationSec": dur,
        }

    sfx_dir = get_artifacts_dir() / "sfx_cache"
    sfx_dir.mkdir(parents=True, exist_ok=True)
    out_wav = sfx_dir / f"synth_{normalized}.wav"
    lavfi_src, af_chain, dur = SYNTH_SPECS[normalized]

    if not out_wav.exists() or out_wav.stat().st_size < 1000:
        ffmpeg, _ = ensure_ffmpeg()
        cmd = [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            lavfi_src,
            "-af",
            af_chain,
            "-ac",
            "2",
            "-ar",
            "48000",
            "-acodec",
            "pcm_s16le",
            str(out_wav),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not out_wav.exists():
            raise RuntimeError(f"Failed to synthesize SFX '{normalized}': {proc.stderr[-500:]}")

    return {
        "sfxType": normalized,
        "filePath": str(out_wav.resolve()),
        "source": "synthesized",
        "durationSec": dur,
    }

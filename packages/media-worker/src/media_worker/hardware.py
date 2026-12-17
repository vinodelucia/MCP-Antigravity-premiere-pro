"""Hardware auto-profiler & cost/model escalation estimator for multi-machine portability."""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
from typing import Any

from .ffmpeg_utils import _run


def _detect_nvidia_gpu() -> dict[str, Any] | None:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return None
    try:
        proc = subprocess.run(
            [smi, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        first = proc.stdout.strip().splitlines()[0]
        parts = [p.strip() for p in first.split(",")]
        name = parts[0]
        vram_mb = int(float(parts[1])) if len(parts) > 1 else 0
        return {"name": name, "vramMb": vram_mb}
    except Exception:
        return None


def _detect_ffmpeg_encoders() -> list[str]:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return ["libx264"]
    try:
        proc = _run([ffmpeg, "-hide_banner", "-encoders"], timeout=10)
        found = []
        for enc in ("h264_nvenc", "hevc_nvenc", "h264_amf", "h264_qsv", "prores_ks", "libx264"):
            if enc in proc.stdout:
                found.append(enc)
        return found or ["libx264"]
    except Exception:
        return ["libx264"]


def _detect_ram_gb() -> float:
    try:
        import psutil

        return round(psutil.virtual_memory().total / (1024**3), 1)
    except Exception:
        return 8.0


def detect_hardware_profile() -> dict[str, Any]:
    cpu_count = os.cpu_count() or 4
    ram_gb = _detect_ram_gb()
    gpu = _detect_nvidia_gpu()
    encoders = _detect_ffmpeg_encoders()

    cuda_ready = False
    try:
        import ctranslate2

        cuda_ready = bool(gpu is not None and ctranslate2.get_cuda_device_count() > 0)
    except Exception:
        cuda_ready = gpu is not None

    if gpu and gpu["vramMb"] >= 8000 and cuda_ready:
        tier = "workstation"
        whisper_model = "small"
        max_whisper_model = "large-v3-turbo"
        whisper_device = "cuda"
        reframe_fps = 8.0
    elif gpu and gpu["vramMb"] >= 4000 and cuda_ready:
        tier = "mid-gpu"
        whisper_model = "small"
        max_whisper_model = "medium"
        whisper_device = "cuda"
        reframe_fps = 6.0
    else:
        tier = "cpu-laptop"
        whisper_model = "base" if ram_gb >= 12 and cpu_count >= 6 else "tiny"
        max_whisper_model = "small"
        whisper_device = "cpu"
        reframe_fps = 4.0

    preferred_encoder = (
        "h264_nvenc"
        if "h264_nvenc" in encoders
        else "h264_amf"
        if "h264_amf" in encoders
        else "h264_qsv"
        if "h264_qsv" in encoders
        else "libx264"
    )

    return {
        "os": platform.system(),
        "osRelease": platform.release(),
        "machine": platform.machine(),
        "cpuCores": cpu_count,
        "ramGb": ram_gb,
        "gpu": gpu,
        "cudaReady": cuda_ready,
        "availableEncoders": encoders,
        "preferredEncoder": preferred_encoder,
        "hardwareTier": tier,
        "recommendations": {
            "defaultWhisperModel": whisper_model,
            "maxRecommendedWhisperModel": max_whisper_model,
            "whisperDevice": whisper_device,
            "smartReframeAnalysisFps": reframe_fps,
        },
    }


COMPLEX_LLM_TASKS = {
    "viral_curation",
    "narrative_stringout",
    "complex_multicam_edit",
    "full_editorial_rewrite",
}


def estimate_job_cost(
    task_type: str,
    duration_sec: float = 0.0,
    clip_count: int = 1,
    current_model: str = "Hydrogen Low",
    hardware_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    hw = hardware_profile or detect_hardware_profile()
    hw_tier = hw["hardwareTier"]
    dur_min = max(0.0, float(duration_sec)) / 60.0

    # Estimate local worker compute seconds (Whisper + OpenCV/FFmpeg)
    speed_factor = 0.06 if hw_tier == "workstation" else 0.10 if hw_tier == "mid-gpu" else 0.55
    if task_type in ("smart_reframe", "viral_package"):
        speed_factor *= 1.6
    elif task_type in ("phrase_cut", "silence_detect", "technical_qc", "loudness", "preprocess"):
        speed_factor = 0.02 if hw_tier != "cpu-laptop" else 0.08

    estimated_local_sec = round(max(1.5, float(duration_sec) * speed_factor + max(0, clip_count - 1) * 1.2), 1)

    is_complex_llm = task_type in COMPLEX_LLM_TASKS or (clip_count >= 15 and task_type == "timeline_restructure")
    is_heavy_local = estimated_local_sec > 45.0 or (hw_tier == "cpu-laptop" and dur_min > 10.0)

    is_low_llm = "low" in current_model.lower()
    requires_approval = bool((is_complex_llm and is_low_llm) or is_heavy_local)

    if is_complex_llm:
        tier = "high_reasoning"
        rec_model = "Gemini 4 Neon (High) ou Gemini 4 Hydrogen (Medium/High)"
        reason = (
            f"Tarefa '{task_type}' envolve julgamento editorial complexo ({dur_min:.1f} min, {clip_count} clipes). "
            "Modelos maiores evitam cortes narrativos desconexos."
        )
        econ_alt = "Usar Hydrogen Low executando apenas corte mecânico por timestamps/silêncios sem reestruturação narrativa."
    elif is_heavy_local:
        tier = "heavy_local_compute"
        rec_model = f"{current_model} (local hardware='{hw_tier}', Whisper='{hw['recommendations']['defaultWhisperModel']}')"
        reason = (
            f"Processamento local estimado em ~{estimated_local_sec:.0f}s nesta máquina ({hw_tier}) para {dur_min:.1f} min de mídia."
        )
        econ_alt = "Processar apenas uma janela específica (ex.: via ai_cut_by_phrase ou trecho selecionado) em vez do vídeo inteiro."
    else:
        tier = "economic"
        rec_model = current_model
        reason = f"Execução local rápida (~{estimated_local_sec:.0f}s em {hw_tier}) e baixa complexidade de raciocínio."
        econ_alt = "Já está no modo mais econômico possível."

    return {
        "taskType": task_type,
        "durationSec": round(float(duration_sec), 2),
        "clipCount": int(clip_count),
        "currentModel": current_model,
        "hardwareTier": hw_tier,
        "tier": tier,
        "recommendedModel": rec_model,
        "estimatedLocalSeconds": estimated_local_sec,
        "requiresUserApproval": requires_approval,
        "reason": reason,
        "economicAlternative": econ_alt,
    }

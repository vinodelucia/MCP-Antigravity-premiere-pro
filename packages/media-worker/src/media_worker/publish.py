"""Publish Package Engine: smart thumbnail scoring, YouTube chapters, hashtags, and ENTREGA markdown."""

from __future__ import annotations

import base64
import math
import os
import re
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .cache import get_artifacts_dir
from .vision import _compose_contact_sheet, _resolve_yunet_model


def _format_yt_ts(sec: float) -> str:
    total = max(0, int(round(sec)))
    h = total // 3600
    m = (total % 3600) // 60
    s = total % 60
    if h > 0:
        return f"{h:d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def _clean_chapter_title(text: str, fallback: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9à-ÿÀ-Ÿ\s-]", " ", text or "").strip()
    words = [w for w in cleaned.split() if len(w) > 1]
    if not words:
        return fallback
    snippet = " ".join(words[:5])
    return snippet[:1].upper() + snippet[1:]


def _generate_chapters(segments: list[dict[str, Any]] | None, target_chapters: int) -> list[dict[str, Any]]:
    if not segments:
        return [{"timeSec": 0.0, "timestamp": "00:00", "title": "Introdução"}]

    count = max(1, min(target_chapters, len(segments)))
    step = len(segments) / float(count)
    chapters: list[dict[str, Any]] = []
    seen_ts: set[int] = set()

    for idx in range(count):
        seg_idx = 0 if idx == 0 else min(len(segments) - 1, int(round(idx * step)))
        seg = segments[seg_idx]
        t_sec = 0.0 if idx == 0 else float(seg.get("startSec", 0.0))
        t_int = int(round(t_sec))
        if t_int in seen_ts and idx > 0:
            continue
        seen_ts.add(t_int)
        title = _clean_chapter_title(str(seg.get("text", "")), f"Parte {idx + 1}")
        chapters.append({
            "timeSec": round(t_sec, 2),
            "timestamp": _format_yt_ts(t_sec),
            "title": title,
        })
    return chapters


def _select_thumbnails(file_path: str, out_dir: Path, thumbnail_count: int) -> tuple[list[dict[str, Any]], str | None, str | None]:
    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {file_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = (total_frames / fps) if fps > 0 else 0.0
    sample_n = min(18, max(thumbnail_count * 3, 6))

    detector = None
    if hasattr(cv2, "FaceDetectorYN"):
        model_path = _resolve_yunet_model(allow_download=False)
        if model_path:
            try:
                detector = cv2.FaceDetectorYN.create(model_path, "", (320, 180), 0.60, 0.3, 10)
            except Exception:
                detector = None

    candidates: list[dict[str, Any]] = []
    try:
        for i in range(sample_n):
            ts = (duration * (i + 0.5) / float(sample_n)) if duration > 0 else float(i) * 0.5
            cap.set(cv2.CAP_PROP_POS_MSEC, ts * 1000.0)
            ret, frame = cap.read()
            if not ret:
                continue
            small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
            brightness = float(np.mean(gray))
            bright_balance = max(0.25, 1.0 - abs(brightness - 128.0) / 140.0)

            has_face = False
            face_bonus = 1.0
            if detector is not None:
                _, faces = detector.detect(small)
                if faces is not None and len(faces) > 0:
                    has_face = True
                    face_bonus = 1.65

            score = round(sharpness * bright_balance * face_bonus, 2)
            candidates.append({
                "timeSec": round(ts, 2),
                "score": score,
                "hasFace": has_face,
                "frame": frame,
            })
    finally:
        cap.release()

    if not candidates:
        return [], None, None

    min_spacing = max(0.4, duration / float(max(2, thumbnail_count + 2)))
    candidates.sort(key=lambda c: c["score"], reverse=True)
    picked: list[dict[str, Any]] = []
    for cand in candidates:
        if all(abs(cand["timeSec"] - p["timeSec"]) >= min_spacing for p in picked):
            picked.append(cand)
            if len(picked) >= thumbnail_count:
                break
    while len(picked) < min(thumbnail_count, len(candidates)):
        nxt = next(c for c in candidates if c not in picked)
        picked.append(nxt)

    picked.sort(key=lambda p: p["timeSec"])
    thumb_meta: list[dict[str, Any]] = []
    sheet_inputs: list[tuple[float, np.ndarray]] = []
    for idx, p in enumerate(picked, start=1):
        jpg_path = out_dir / f"thumb_{idx}_{int(round(p['timeSec'] * 1000))}ms.jpg"
        cv2.imwrite(str(jpg_path), p["frame"], [cv2.IMWRITE_JPEG_QUALITY, 90])
        thumb_meta.append({
            "index": idx,
            "timeSec": p["timeSec"],
            "timestamp": _format_yt_ts(p["timeSec"]),
            "score": p["score"],
            "hasFace": p["hasFace"],
            "filePath": str(jpg_path),
        })
        sheet_inputs.append((p["timeSec"], p["frame"]))

    sheet_path: str | None = None
    sheet_b64: str | None = None
    if sheet_inputs:
        sheet_img = _compose_contact_sheet(sheet_inputs, max_width=960)
        ok, buf = cv2.imencode(".jpg", sheet_img, [cv2.IMWRITE_JPEG_QUALITY, 78])
        if ok:
            sp = out_dir / "thumbnails_contact_sheet.jpg"
            sp.write_bytes(buf.tobytes())
            sheet_path = str(sp)
            sheet_b64 = base64.b64encode(buf.tobytes()).decode("ascii")

    return thumb_meta, sheet_path, sheet_b64


def build_publish_package(
    file_path: str,
    segments: list[dict[str, Any]] | None = None,
    title_hint: str | None = None,
    target_chapters: int = 6,
    thumbnail_count: int = 3,
    output_dir: str | None = None,
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    stem = re.sub(r"[^a-zA-Z0-9_-]", "_", Path(file_path).stem)[:42] or "video"
    out_dir = Path(output_dir) if output_dir else (get_artifacts_dir() / "publish" / stem)
    out_dir.mkdir(parents=True, exist_ok=True)

    chapters = _generate_chapters(segments, target_chapters)
    yt_chapters_text = "\n".join(f"{c['timestamp']} {c['title']}" for c in chapters)

    thumbs, sheet_path, sheet_b64 = _select_thumbnails(file_path, out_dir, max(1, min(6, thumbnail_count)))

    base_topic = (title_hint or (chapters[0]["title"] if chapters else stem)).strip()
    title_suggestions = [
        f"{base_topic} — Guia Prático Completo",
        f"Como Aplicar {base_topic} Sem Erros",
        f"O Que Ninguém Te Conta Sobre {base_topic}",
    ]

    raw_words = re.findall(r"[a-zA-Z0-9à-ÿÀ-Ÿ]{5,}", " ".join(s.get("text", "") for s in (segments or [])[:12]).lower())
    uniq_tags: list[str] = []
    for w in raw_words:
        if w not in uniq_tags:
            uniq_tags.append(w)
        if len(uniq_tags) >= 5:
            break
    hashtags = [f"#{t}" for t in uniq_tags] or ["#edicaodevideo", "#premierepro", "#conteudo"]

    report_path = out_dir / f"ENTREGA_{stem}.md"
    md_lines = [
        f"# Pacote de Publicação — {base_topic}",
        "",
        "## Sugestões de Título",
        *[f"- {t}" for t in title_suggestions],
        "",
        "## Capítulos (Copiar para YouTube)",
        "```text",
        yt_chapters_text,
        "```",
        "",
        "## Thumbnails Selecionadas",
        *[
            f"- Opção {t['index']} (`{t['timestamp']}` · score `{t['score']}` · rosto={t['hasFace']}): `{t['filePath']}`"
            for t in thumbs
        ],
        "",
        "## Hashtags",
        " ".join(hashtags),
        "",
    ]
    report_path.write_text("\n".join(md_lines), encoding="utf-8")

    return {
        "reportPath": str(report_path),
        "contactSheetPath": sheet_path,
        "contactSheetBase64": sheet_b64,
        "thumbnails": thumbs,
        "chapters": chapters,
        "youtubeChaptersText": yt_chapters_text,
        "titleSuggestions": title_suggestions,
        "hashtags": hashtags,
    }

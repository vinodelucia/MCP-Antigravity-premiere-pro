"""Animated Captions Engine: 5 ASS presets + auto-emoji + transparent ProRes/QuickTime alpha render."""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

from .cache import get_artifacts_dir
from .ffmpeg_utils import render_ass_to_alpha_mov

EMOJI_KEYWORDS: dict[str, str] = {
    "dinheiro": "💰",
    "money": "💰",
    "lucro": "📈",
    "crescimento": "🚀",
    "viral": "🔥",
    "fogo": "🔥",
    "dica": "💡",
    "ideia": "💡",
    "segredo": "🤫",
    "erro": "❌",
    "atenção": "⚠️",
    "atencao": "⚠️",
    "rápido": "⚡",
    "rapido": "⚡",
    "video": "🎬",
    "vídeo": "🎬",
    "edição": "✂️",
    "edicao": "✂️",
    "tempo": "⏱️",
    "camera": "🎥",
    "câmera": "🎥",
    "sucesso": "🏆",
    "meta": "🎯",
}


def _ass_time(sec: float) -> str:
    cs_total = max(0, int(round(sec * 100)))
    cs = cs_total % 100
    s_total = cs_total // 100
    s = s_total % 60
    m_total = s_total // 60
    m = m_total % 60
    h = m_total // 60
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _clean_word(w: str) -> str:
    return w.replace("{", "").replace("}", "").strip()


def _maybe_emoji(phrase: str) -> str:
    lower = phrase.lower()
    for kw, emoji in EMOJI_KEYWORDS.items():
        if kw in lower:
            return f" {emoji}"
    return ""


def _chunk_words(words: list[dict[str, Any]], max_words: int) -> list[list[dict[str, Any]]]:
    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    for w in words:
        text = _clean_word(w.get("word", ""))
        if not text:
            continue
        cur.append({**w, "word": text})
        ends_sentence = text.endswith((".", "!", "?", ","))
        if len(cur) >= max_words or (ends_sentence and len(cur) >= 2):
            chunks.append(cur)
            cur = []
    if cur:
        chunks.append(cur)
    return chunks


def _hex_to_ass_color(hex_color: str, alpha_hex: str = "00") -> str:
    clean = hex_color.strip().lstrip("#")
    if len(clean) != 6:
        raise ValueError(f"Invalid hex color (expected #RRGGBB): {hex_color}")
    rr, gg, bb = clean[0:2].upper(), clean[2:4].upper(), clean[4:6].upper()
    return f"&H{alpha_hex.upper()}{bb}{gg}{rr}"


def _build_ass_content(
    words: list[dict[str, Any]],
    style: str,
    width: int,
    height: int,
    max_words_per_line: int,
    auto_emoji: bool,
    uppercase: bool,
    margin_v: int,
    font_name: str | None = None,
    font_size: int | None = None,
    primary_color_hex: str | None = None,
    highlight_color_hex: str | None = None,
    outline_color_hex: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    # ASS colors are &HAABBGGRR
    preset_defaults: dict[str, dict[str, Any]] = {
        "hormozi_pop": {
            "font": "Arial Black", "size": 74, "primary": "&H00FFFFFF", "secondary": "&H0000FFFF",
            "outline": "&H00000000", "back": "&H80000000", "bold": -1, "spacing": 0,
            "border_style": 1, "outline_w": 6, "shadow": 3, "margin_lr": 40, "highlight": "&H0000FFAA&",
        },
        "karaoke_highlight": {
            "font": "Arial", "size": 66, "primary": "&H0000D7FF", "secondary": "&H00FFFFFF",
            "outline": "&H00121212", "back": "&H80000000", "bold": -1, "spacing": 0,
            "border_style": 1, "outline_w": 5, "shadow": 2, "margin_lr": 40, "highlight": "&H0000D7FF&",
        },
        "box_bounce": {
            "font": "Arial", "size": 62, "primary": "&H00FFFFFF", "secondary": "&H0000FFFF",
            "outline": "&H00101010", "back": "&HC01A1A1A", "bold": -1, "spacing": 0,
            "border_style": 3, "outline_w": 12, "shadow": 0, "margin_lr": 40, "highlight": "&H0000FFFF&",
        },
        "minimal_editorial": {
            "font": "Segoe UI", "size": 54, "primary": "&H00F4F4F5", "secondary": "&H00FFFFFF",
            "outline": "&H0018181B", "back": "&H60000000", "bold": 0, "spacing": 1,
            "border_style": 1, "outline_w": 3, "shadow": 1, "margin_lr": 48, "highlight": "&H00FFFFFF&",
        },
        "cinema_fade": {
            "font": "Georgia", "size": 52, "primary": "&H00EAEAEA", "secondary": "&H00FFFFFF",
            "outline": "&H00000000", "back": "&H90000000", "bold": 0, "spacing": 0,
            "border_style": 1, "outline_w": 2, "shadow": 2, "margin_lr": 60, "highlight": "&H00FFFFFF&",
        },
    }
    cfg = dict(preset_defaults.get(style, preset_defaults["hormozi_pop"]))
    if font_name:
        cfg["font"] = font_name
    if font_size:
        cfg["size"] = int(font_size)
    if primary_color_hex:
        cfg["primary"] = _hex_to_ass_color(primary_color_hex, "00")
    if outline_color_hex:
        cfg["outline"] = _hex_to_ass_color(outline_color_hex, "00")
    active_hl_ass = cfg["highlight"]
    if highlight_color_hex:
        hl_ass = _hex_to_ass_color(highlight_color_hex, "00")
        cfg["secondary"] = hl_ass
        active_hl_ass = hl_ass + "&"

    selected_style = (
        f"Style: Default,{cfg['font']},{cfg['size']},{cfg['primary']},{cfg['secondary']},"
        f"{cfg['outline']},{cfg['back']},{cfg['bold']},0,0,0,100,100,{cfg['spacing']},0,"
        f"{cfg['border_style']},{cfg['outline_w']},{cfg['shadow']},2,{cfg['margin_lr']},{cfg['margin_lr']},{margin_v},1"
    )

    header = "\n".join(
        [
            "[Script Info]",
            "ScriptType: v4.00+",
            f"PlayResX: {width}",
            f"PlayResY: {height}",
            "ScaledBorderAndShadow: yes",
            "WrapStyle: 2",
            "",
            "[V4+ Styles]",
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
            selected_style,
            "",
            "[Events]",
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        ]
    )

    chunks = _chunk_words(words, max_words_per_line)
    events: list[str] = []
    cues: list[dict[str, Any]] = []

    for chunk in chunks:
        c_start = float(chunk[0]["startSec"])
        c_end = max(c_start + 0.15, float(chunk[-1]["endSec"]))
        raw_phrase = " ".join(w["word"] for w in chunk)
        emoji = _maybe_emoji(raw_phrase) if auto_emoji else ""
        cues.append({"startSec": c_start, "endSec": c_end, "text": (raw_phrase + emoji).strip()})

        if style == "hormozi_pop":
            for active_idx, w in enumerate(chunk):
                w_start = float(w["startSec"])
                w_end = max(w_start + 0.06, float(w["endSec"]))
                parts = []
                for j, item in enumerate(chunk):
                    txt = item["word"].upper() if uppercase else item["word"]
                    if j == active_idx:
                        parts.append(f"{{\\c{active_hl_ass}\\fscx115\\fscy115\\t(0,80,\\fscx108\\fscy108)}}" + txt + r"{\r}")
                    else:
                        parts.append(txt)
                line = " ".join(parts) + emoji
                events.append(f"Dialogue: 0,{_ass_time(w_start)},{_ass_time(w_end)},Default,,0,0,0,,{line}")
        elif style == "karaoke_highlight":
            parts = []
            for item in chunk:
                dur_cs = max(5, int(round((float(item["endSec"]) - float(item["startSec"])) * 100)))
                txt = item["word"].upper() if uppercase else item["word"]
                parts.append(f"{{\\kf{dur_cs}}}{txt}")
            line = " ".join(parts) + emoji
            events.append(f"Dialogue: 0,{_ass_time(c_start)},{_ass_time(c_end)},Default,,0,0,0,,{line}")
        elif style == "box_bounce":
            txt = (raw_phrase.upper() if uppercase else raw_phrase) + emoji
            line = r"{\fscx88\fscy88\t(0,90,\fscx104\fscy104)\t(90,150,\fscx100\fscy100)}" + txt
            events.append(f"Dialogue: 0,{_ass_time(c_start)},{_ass_time(c_end)},Default,,0,0,0,,{line}")
        elif style == "minimal_editorial":
            txt = raw_phrase + emoji
            line = r"{\fad(80,80)}" + txt
            events.append(f"Dialogue: 0,{_ass_time(c_start)},{_ass_time(c_end)},Default,,0,0,0,,{line}")
        else:  # cinema_fade
            txt = raw_phrase + emoji
            line = r"{\fad(160,160)}" + txt
            events.append(f"Dialogue: 0,{_ass_time(c_start)},{_ass_time(c_end)},Default,,0,0,0,,{line}")

    return header + "\n" + "\n".join(events) + "\n", cues


def _cues_to_srt(cues: list[dict[str, Any]]) -> str:
    def fmt(sec: float) -> str:
        ms_total = max(0, int(round(sec * 1000)))
        ms = ms_total % 1000
        s_total = ms_total // 1000
        s = s_total % 60
        m_total = s_total // 60
        m = m_total % 60
        h = m_total // 60
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    lines = []
    for i, c in enumerate(cues, start=1):
        lines.append(str(i))
        lines.append(f"{fmt(c['startSec'])} --> {fmt(c['endSec'])}")
        lines.append(c["text"])
        lines.append("")
    return "\n".join(lines)


def generate_animated_captions(
    words: list[dict[str, Any]],
    style: str = "hormozi_pop",
    width: int = 1080,
    height: int = 1920,
    fps: float = 30.0,
    max_words_per_line: int = 3,
    auto_emoji: bool = True,
    uppercase: bool = True,
    margin_v: int | None = None,
    font_name: str | None = None,
    font_size: int | None = None,
    primary_color_hex: str | None = None,
    highlight_color_hex: str | None = None,
    outline_color_hex: str | None = None,
    render_mov: bool = True,
    output_dir: str | None = None,
) -> dict[str, Any]:
    if not words:
        raise ValueError("Word timestamps list cannot be empty.")

    resolved_margin_v = margin_v if margin_v is not None else int(round(height * 0.22))
    out_base = Path(output_dir) if output_dir else (get_artifacts_dir() / "captions")
    out_base.mkdir(parents=True, exist_ok=True)
    job_id = uuid.uuid4().hex[:8]

    ass_text, cues = _build_ass_content(
        words=words,
        style=style,
        width=width,
        height=height,
        max_words_per_line=max_words_per_line,
        auto_emoji=auto_emoji,
        uppercase=uppercase,
        margin_v=resolved_margin_v,
        font_name=font_name,
        font_size=font_size,
        primary_color_hex=primary_color_hex,
        highlight_color_hex=highlight_color_hex,
        outline_color_hex=outline_color_hex,
    )

    ass_path = out_base / f"captions_{style}_{job_id}.ass"
    srt_path = out_base / f"captions_{style}_{job_id}.srt"
    ass_path.write_text(ass_text, encoding="utf-8")
    srt_path.write_text(_cues_to_srt(cues), encoding="utf-8")

    duration_sec = max(float(words[-1]["endSec"]) + 0.5, 1.0)
    render_info = None
    if render_mov:
        mov_path = out_base / f"captions_{style}_{job_id}.mov"
        render_info = render_ass_to_alpha_mov(
            ass_path=str(ass_path),
            out_mov_path=str(mov_path),
            width=width,
            height=height,
            fps=fps,
            duration_sec=duration_sec,
        )

    return {
        "style": style,
        "cueCount": len(cues),
        "cues": cues,
        "assPath": str(ass_path),
        "srtPath": str(srt_path),
        "movPath": render_info["outputPath"] if render_info else None,
        "render": render_info,
    }

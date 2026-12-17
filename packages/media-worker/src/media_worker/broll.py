"""AutoB-Roll planner, local library matcher, and optional Pexels/Pixabay stock fetcher."""

from __future__ import annotations

import json
import os
import re
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from .cache import get_artifacts_dir
from .ffmpeg_utils import probe_media

MEDIA_EXTENSIONS = {".mp4", ".mov", ".mkv", ".m4v", ".webm", ".jpg", ".jpeg", ".png"}

STOPWORDS = {
    # Portuguese
    "a", "o", "as", "os", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas",
    "para", "por", "com", "sem", "que", "uma", "uns", "umas", "isso", "esse", "essa",
    "este", "esta", "gente", "entao", "mais", "muito", "tambem", "porque", "quando",
    "sobre", "como", "aqui", "ali", "onde", "fazer", "feito", "falar", "coisa", "coisas",
    "tudo", "nada", "todo", "toda", "pode", "vai", "tem", "sao", "foi", "ser", "estar",
    "voces", "voce", "nosso", "nossa", "pelo", "pela", "entretanto", "entonces", "mesmo",
    "ainda", "agora", "entender", "exemplo", "caso", "parte", "forma", "jeito",
    # English
    "the", "and", "that", "with", "this", "from", "have", "will", "your", "about",
    "what", "when", "where", "they", "them", "into", "just", "like", "very", "more",
    "some", "there", "their", "then", "also", "make", "made", "thing", "things",
}


def _fold_text(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def _tokenize_visual(text: str, min_len: int = 4) -> list[str]:
    folded = _fold_text(text)
    cleaned = re.sub(r"[^a-z0-9\s]", " ", folded)
    tokens: list[str] = []
    seen: set[str] = set()
    for tok in cleaned.split():
        if len(tok) < min_len or tok in STOPWORDS:
            continue
        if tok not in seen:
            seen.add(tok)
            tokens.append(tok)
    return tokens


def _index_local_library(dirs: list[str]) -> list[dict[str, Any]]:
    indexed: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    for raw_dir in dirs:
        if not raw_dir:
            continue
        root = Path(raw_dir)
        if not root.exists() or not root.is_dir():
            continue
        for entry in root.rglob("*"):
            if not entry.is_file() or entry.suffix.lower() not in MEDIA_EXTENSIONS:
                continue
            resolved = str(entry.resolve())
            if resolved in seen_paths:
                continue
            seen_paths.add(resolved)
            # Tokenize filename + immediate parent folder name for semantic matching
            parent_name = entry.parent.name if entry.parent != root else ""
            raw_hint = f"{parent_name} {entry.stem}".replace("_", " ").replace("-", " ")
            tokens = set(_tokenize_visual(raw_hint, min_len=3))
            indexed.append({
                "filePath": resolved,
                "name": entry.name,
                "tokens": tokens,
            })
    return indexed


def _match_local_asset(
    keywords: list[str],
    assets: list[dict[str, Any]],
    used_paths: set[str],
) -> dict[str, Any] | None:
    if not assets or not keywords:
        return None
    kw_set = set(keywords)
    best_asset: dict[str, Any] | None = None
    best_score = 0.0

    for asset in assets:
        if asset["filePath"] in used_paths and len(assets) > len(used_paths):
            continue
        a_tokens = asset["tokens"]
        if not a_tokens:
            continue
        exact_hits = len(kw_set & a_tokens)
        partial_hits = 0.0
        if exact_hits == 0:
            for kw in kw_set:
                for tok in a_tokens:
                    if kw in tok or tok in kw:
                        partial_hits += 0.6
                        break
        union_size = max(1, len(kw_set | a_tokens))
        score = (exact_hits + partial_hits) / float(union_size)
        if exact_hits > 0:
            score += exact_hits * 0.25
        if score > best_score:
            best_score = score
            best_asset = asset

    return best_asset if best_score > 0.0 else None


def _fetch_pexels_video(
    query: str,
    orientation: str,
    api_key: str,
    cache_dir: Path,
) -> str | None:
    params = urllib.parse.urlencode({
        "query": query,
        "orientation": orientation,
        "per_page": 3,
    })
    url = f"https://api.pexels.com/videos/search?{params}"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": api_key,
            "User-Agent": "PremiereProStudioMCP/2.5",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    videos = data.get("videos") or []
    if not videos:
        return None

    for vid in videos:
        vid_id = vid.get("id")
        if not vid_id:
            continue
        cache_file = cache_dir / f"pexels_{vid_id}.mp4"
        if cache_file.exists() and cache_file.stat().st_size > 10_000:
            return str(cache_file)

        files = vid.get("video_files") or []
        mp4s = [f for f in files if f.get("file_type") == "video/mp4" and (f.get("width") or 0) <= 1920]
        if not mp4s:
            mp4s = [f for f in files if f.get("link")]
        if not mp4s:
            continue
        mp4s.sort(key=lambda f: int(f.get("width") or 0), reverse=True)
        dl_url = mp4s[0].get("link")
        if not dl_url:
            continue
        dl_req = urllib.request.Request(dl_url, headers={"User-Agent": "PremiereProStudioMCP/2.5"})
        with urllib.request.urlopen(dl_req, timeout=30) as dl_resp:
            cache_file.write_bytes(dl_resp.read())
        if cache_file.exists() and cache_file.stat().st_size > 10_000:
            return str(cache_file)
    return None


def _fetch_pixabay_video(
    query: str,
    orientation: str,
    api_key: str,
    cache_dir: Path,
) -> str | None:
    params = urllib.parse.urlencode({
        "key": api_key,
        "q": query,
        "per_page": 3,
    })
    url = f"https://pixabay.com/api/videos/?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "PremiereProStudioMCP/2.5"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    hits = data.get("hits") or []
    if not hits:
        return None

    for hit in hits:
        vid_id = hit.get("id")
        if not vid_id:
            continue
        cache_file = cache_dir / f"pixabay_{vid_id}.mp4"
        if cache_file.exists() and cache_file.stat().st_size > 10_000:
            return str(cache_file)

        vids = hit.get("videos") or {}
        chosen = vids.get("large") or vids.get("medium") or vids.get("small")
        if not isinstance(chosen, dict) or not chosen.get("url"):
            continue
        dl_req = urllib.request.Request(chosen["url"], headers={"User-Agent": "PremiereProStudioMCP/2.5"})
        with urllib.request.urlopen(dl_req, timeout=30) as dl_resp:
            cache_file.write_bytes(dl_resp.read())
        if cache_file.exists() and cache_file.stat().st_size > 10_000:
            return str(cache_file)
    return None


def plan_and_fetch_broll(
    segments: list[dict[str, Any]],
    interval_sec: float = 7.0,
    slot_duration_sec: float = 3.5,
    max_slots: int = 10,
    local_library_dirs: list[str] | None = None,
    stock_provider: str = "auto",
    orientation: str = "landscape",
    pexels_api_key: str | None = None,
    pixabay_api_key: str | None = None,
    start_sec: float | None = None,
    end_sec: float | None = None,
    custom_queries: list[str] | None = None,
) -> dict[str, Any]:
    if not segments:
        return {
            "slotCount": 0,
            "matchedCount": 0,
            "unmatchedCount": 0,
            "stockStatus": "no_segments",
            "slots": [],
        }

    filtered_segs = []
    for seg in segments:
        s0 = float(seg.get("startSec", 0.0))
        s1 = float(seg.get("endSec", s0))
        if start_sec is not None and s1 <= start_sec:
            continue
        if end_sec is not None and s0 >= end_sec:
            continue
        filtered_segs.append(seg)

    dirs: list[str] = list(local_library_dirs or [])
    env_dirs = os.environ.get("PREMIERE_STUDIO_BROLL_DIR", "")
    if env_dirs:
        dirs.extend([d.strip() for d in env_dirs.split(";") if d.strip()])
    local_assets = _index_local_library(dirs)

    resolved_pexels = pexels_api_key or os.environ.get("PEXELS_API_KEY") or ""
    resolved_pixabay = pixabay_api_key or os.environ.get("PIXABAY_API_KEY") or ""

    cache_dir = get_artifacts_dir() / "broll_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    next_slot_at = (float(start_sec) + 1.0) if start_sec is not None else 2.0
    used_paths: set[str] = set()
    slots: list[dict[str, Any]] = []
    matched_count = 0

    for seg in filtered_segs:
        if len(slots) >= max_slots:
            break
        s0 = float(seg.get("startSec", 0.0))
        s1 = float(seg.get("endSec", s0))
        if s0 < next_slot_at or (s1 - s0) < 1.2:
            continue

        keywords = _tokenize_visual(str(seg.get("text", "")), min_len=4)[:4]
        slot_idx = len(slots)
        if custom_queries and slot_idx < len(custom_queries) and custom_queries[slot_idx].strip():
            search_query = custom_queries[slot_idx].strip()
        elif keywords:
            search_query = " ".join(keywords[:2])
        else:
            search_query = "business workspace"

        slot_end = min(s1, s0 + max(1.2, float(slot_duration_sec)))
        slot_dur = round(max(1.2, slot_end - s0), 3)

        match_source = "unmatched"
        file_path: str | None = None
        note: str | None = None
        src_w: int | None = None
        src_h: int | None = None
        media_dur: float | None = None

        local_match = _match_local_asset(keywords, local_assets, used_paths)
        if local_match:
            file_path = local_match["filePath"]
            used_paths.add(file_path)
            match_source = "local_library"

        if not file_path and stock_provider != "none":
            providers: list[str]
            if stock_provider == "pexels":
                providers = ["pexels"]
            elif stock_provider == "pixabay":
                providers = ["pixabay"]
            else:
                providers = ["pexels", "pixabay"]

            for prov in providers:
                try:
                    if prov == "pexels" and resolved_pexels:
                        fetched = _fetch_pexels_video(search_query, orientation, resolved_pexels, cache_dir)
                        if fetched:
                            file_path = fetched
                            match_source = "pexels"
                            break
                    elif prov == "pixabay" and resolved_pixabay:
                        fetched = _fetch_pixabay_video(search_query, orientation, resolved_pixabay, cache_dir)
                        if fetched:
                            file_path = fetched
                            match_source = "pixabay"
                            break
                except Exception as exc:
                    note = f"{prov} fetch warning: {exc}"

            if not file_path and not note:
                if not resolved_pexels and not resolved_pixabay:
                    note = "No local asset matched and no PEXELS_API_KEY/PIXABAY_API_KEY configured."
                else:
                    note = f"No stock result found for '{search_query}'."

        if file_path:
            matched_count += 1
            try:
                info = probe_media(file_path)
                media_dur = round(float(info.get("durationSec") or 0.0), 3)
                if info.get("video"):
                    src_w = int(info["video"].get("width") or 0) or None
                    src_h = int(info["video"].get("height") or 0) or None
            except Exception:
                pass

        slot_obj: dict[str, Any] = {
            "index": slot_idx,
            "startSec": round(s0, 3),
            "endSec": round(slot_end, 3),
            "durationSec": slot_dur,
            "contextText": str(seg.get("text", "")),
            "suggestedKeywords": keywords,
            "searchQuery": search_query,
            "matchSource": match_source,
            "filePath": file_path,
            "sourceWidth": src_w,
            "sourceHeight": src_h,
            "mediaDurationSec": media_dur,
        }
        if note:
            slot_obj["note"] = note
        slots.append(slot_obj)
        next_slot_at = s0 + max(2.0, float(interval_sec))

    stock_status = (
        "local+stock"
        if (local_assets and (resolved_pexels or resolved_pixabay))
        else "local_only"
        if local_assets
        else "stock_api_ready"
        if (resolved_pexels or resolved_pixabay)
        else "plan_only_no_keys"
    )

    return {
        "slotCount": len(slots),
        "matchedCount": matched_count,
        "unmatchedCount": len(slots) - matched_count,
        "localAssetsIndexed": len(local_assets),
        "stockStatus": stock_status,
        "slots": slots,
    }

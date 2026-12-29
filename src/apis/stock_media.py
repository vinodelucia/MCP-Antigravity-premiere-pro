"""Isolated Pexels & Pixabay stock video API clients with disk caching.
Zero dependency on media_worker core — keeps external HTTP calls cleanly isolated in src/apis/.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = "PremiereProStudioMCP/4.0"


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
            "User-Agent": USER_AGENT,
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
        dl_req = urllib.request.Request(dl_url, headers={"User-Agent": USER_AGENT})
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
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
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
        dl_req = urllib.request.Request(chosen["url"], headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(dl_req, timeout=30) as dl_resp:
            cache_file.write_bytes(dl_resp.read())
        if cache_file.exists() and cache_file.stat().st_size > 10_000:
            return str(cache_file)
    return None


def fetch_stock_video(
    query: str,
    orientation: str,
    provider: str,
    cache_dir: Path,
    pexels_api_key: str | None = None,
    pixabay_api_key: str | None = None,
) -> tuple[str | None, str | None, str | None]:
    """Fetch a stock video from Pexels/Pixabay with local caching.

    Returns:
        (file_path, provider_used, warning_note)
    """
    if provider == "none":
        return None, None, None

    cache_dir.mkdir(parents=True, exist_ok=True)
    if provider == "pexels":
        providers = ["pexels"]
    elif provider == "pixabay":
        providers = ["pixabay"]
    else:
        providers = ["pexels", "pixabay"]

    note: str | None = None
    for prov in providers:
        try:
            if prov == "pexels" and pexels_api_key:
                fetched = _fetch_pexels_video(query, orientation, pexels_api_key, cache_dir)
                if fetched:
                    return fetched, "pexels", None
            elif prov == "pixabay" and pixabay_api_key:
                fetched = _fetch_pixabay_video(query, orientation, pixabay_api_key, cache_dir)
                if fetched:
                    return fetched, "pixabay", None
        except Exception as exc:
            note = f"{prov} fetch warning: {exc}"

    if not note:
        if not pexels_api_key and not pixabay_api_key:
            note = "No local asset matched and no PEXELS_API_KEY/PIXABAY_API_KEY configured."
        else:
            note = f"No stock result found for '{query}'."
    return None, None, note

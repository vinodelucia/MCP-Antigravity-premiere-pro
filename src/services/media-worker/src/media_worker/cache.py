"""Disk cache keyed by file SHA-256 + size + mtime + operation."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any


def get_data_root() -> Path:
    env_dir = os.environ.get("PREMIERE_STUDIO_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    return Path(local_app) / "PremiereProStudioMCP"


def get_cache_dir() -> Path:
    d = get_data_root() / "cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_artifacts_dir() -> Path:
    d = get_data_root() / "artifacts"
    d.mkdir(parents=True, exist_ok=True)
    return d


def file_fingerprint(file_path: str) -> str:
    p = Path(file_path)
    st = p.stat()
    h = hashlib.sha256()
    h.update(str(p.resolve()).encode("utf-8"))
    h.update(f"|{st.st_size}|{st.st_mtime_ns}".encode("utf-8"))
    # Sample head + tail bytes for fast strong fingerprint
    with p.open("rb") as f:
        h.update(f.read(65536))
        if st.st_size > 65536:
            f.seek(max(0, st.st_size - 65536))
            h.update(f.read(65536))
    return h.hexdigest()[:24]


def cache_get(namespace: str, file_path: str, params: dict[str, Any]) -> Any | None:
    try:
        fp = file_fingerprint(file_path)
    except OSError:
        return None
    param_hash = hashlib.sha256(json.dumps(params, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    target = get_cache_dir() / f"{namespace}_{fp}_{param_hash}.json"
    if not target.exists():
        return None
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except Exception:
        return None


def cache_set(namespace: str, file_path: str, params: dict[str, Any], value: Any) -> None:
    try:
        fp = file_fingerprint(file_path)
    except OSError:
        return
    param_hash = hashlib.sha256(json.dumps(params, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    target = get_cache_dir() / f"{namespace}_{fp}_{param_hash}.json"
    tmp = target.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    tmp.replace(target)

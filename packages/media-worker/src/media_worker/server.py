"""Stdio JSON-RPC 2.0 server for the Python Media & AI Worker.
CRITICAL: Never print non-JSON-RPC output to stdout; write all logs to stderr.
"""

from __future__ import annotations

import json
import sys
import traceback
from typing import Any, Callable

from .audio_analysis import (
    analyze_loudness,
    analyze_podcast_speakers,
    detect_beats,
    detect_black_frames,
    detect_silences,
    sync_multicam_audio,
)
from .broll import plan_and_fetch_broll
from .captions import generate_animated_captions
from .fcpxml import generate_premiere_xmeml
from .ffmpeg_utils import ensure_ffmpeg, probe_media
from .hardware import detect_hardware_profile, estimate_job_cost
from .preprocess import preprocess_video
from .publish import build_publish_package
from .sfx import resolve_sfx_asset
from .style_learning import diff_style_snapshots, extract_style_dna, merge_style_profile
from .transcribe import find_phrase_boundaries, load_transcript_file, transcribe_media
from .viral import (
    build_stringout_plan,
    detect_bad_takes,
    detect_filler_words,
    score_viral_candidates,
)
from .vision import compute_color_match, detect_scenes, extract_frames, smart_reframe_track


def _handle_health(_params: dict[str, Any]) -> dict[str, Any]:
    ffmpeg, ffprobe = ensure_ffmpeg()
    return {
        "ok": True,
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "pythonVersion": sys.version.split()[0],
    }


def _resolve_segments(params: dict[str, Any]) -> list[dict[str, Any]]:
    if params.get("segments"):
        return params["segments"]
    if params.get("transcriptPath"):
        return load_transcript_file(params["transcriptPath"]).get("segments", [])
    raise ValueError("Provide segments or transcriptPath.")


def _resolve_words(params: dict[str, Any]) -> list[dict[str, Any]]:
    if params.get("words"):
        return params["words"]
    if params.get("transcriptPath"):
        return load_transcript_file(params["transcriptPath"]).get("words", [])
    raise ValueError("Provide words or transcriptPath.")


METHODS: dict[str, Callable[[dict[str, Any]], Any]] = {
    "system.health": _handle_health,
    "system.hardware_profile": lambda _p: detect_hardware_profile(),
    "system.estimate_job": lambda p: estimate_job_cost(
        task_type=p["taskType"],
        duration_sec=float(p.get("durationSec", 0.0)),
        clip_count=int(p.get("clipCount", 1)),
        current_model=str(p.get("currentModel", "Hydrogen Low")),
    ),
    "media.probe": lambda p: probe_media(p["filePath"]),
    "media.preprocess_video": lambda p: preprocess_video(
        file_path=p["filePath"],
        sequence_meta=p.get("sequenceMeta"),
        include_topic_sample=bool(p.get("includeTopicSample", True)),
        max_sample_sec=float(p.get("maxSampleSec", 24.0)),
        language=p.get("language"),
    ),
    "media.transcribe": lambda p: transcribe_media(
        file_path=p["filePath"],
        model_size=p.get("modelSize", "small"),
        language=p.get("language"),
        device=p.get("device", "auto"),
        use_cache=p.get("useCache", True),
        include_segments=bool(p.get("includeSegments", False)),
        include_words=bool(p.get("includeWords", False)),
        include_srt=bool(p.get("includeSrt", False)),
        initial_prompt=p.get("initialPrompt"),
    ),
    "media.find_phrase_boundaries": lambda p: find_phrase_boundaries(
        file_path=p["filePath"],
        approx_start_sec=float(p["approxStartSec"]),
        start_phrase=p["startPhrase"],
        approx_end_sec=float(p["approxEndSec"]),
        end_phrase=p["endPhrase"],
        window_padding_sec=float(p.get("windowPaddingSec", 18.0)),
        language=p.get("language", "pt"),
        model_size=p.get("modelSize", "small"),
        initial_prompt=p.get("initialPrompt"),
    ),
    "media.detect_silences": lambda p: detect_silences(
        file_path=p["filePath"],
        threshold_db=float(p.get("thresholdDb", -35.0)),
        min_silence_sec=float(p.get("minSilenceSec", 0.45)),
        padding_before_sec=float(p.get("paddingBeforeSec", 0.08)),
        padding_after_sec=float(p.get("paddingAfterSec", 0.08)),
        start_sec=p.get("startSec"),
        end_sec=p.get("endSec"),
    ),
    "media.analyze_loudness": lambda p: analyze_loudness(
        file_path=p["filePath"],
        target_lufs=float(p.get("targetLufs", -14.0)),
        start_sec=p.get("startSec"),
        end_sec=p.get("endSec"),
    ),
    "media.detect_beats": lambda p: detect_beats(
        file_path=p["filePath"],
        min_bpm=float(p.get("minBpm", 70.0)),
        max_bpm=float(p.get("maxBpm", 175.0)),
    ),
    "media.detect_scenes": lambda p: detect_scenes(
        file_path=p["filePath"],
        threshold=float(p.get("threshold", 0.38)),
        sample_fps=float(p.get("sampleFps", 4.0)),
    ),
    "media.detect_black_frames": lambda p: detect_black_frames(
        file_path=p["filePath"],
        min_duration_sec=float(p.get("minDurationSec", 0.05)),
        pix_th=float(p.get("pixTh", 0.10)),
    ),
    "media.analyze_podcast_speakers": lambda p: analyze_podcast_speakers(
        audio_paths=p["audioPaths"],
        window_sec=float(p.get("windowSec", 0.25)),
        min_shot_sec=float(p.get("minShotSec", 2.0)),
        switch_margin_db=float(p.get("switchMarginDb", 3.5)),
    ),
    "media.sync_multicam_audio": lambda p: sync_multicam_audio(
        audio_paths=p["audioPaths"],
        max_offset_sec=float(p.get("maxOffsetSec", 60.0)),
    ),
    "media.smart_reframe_track": lambda p: smart_reframe_track(
        file_path=p["filePath"],
        target_aspect=p.get("targetAspect", "9:16"),
        target_width=p.get("targetWidth"),
        target_height=p.get("targetHeight"),
        analysis_fps=float(p.get("analysisFps", 6.0)),
        smoothing=float(p.get("smoothing", 0.28)),
        deadzone=float(p.get("deadzone", 0.04)),
        extra_zoom_pct=float(p.get("extraZoomPct", 0.0)),
        keyframe_epsilon=float(p.get("keyframeEpsilon", 0.012)),
        use_yunet=bool(p.get("useYunet", True)),
        start_sec=p.get("startSec"),
        end_sec=p.get("endSec"),
        layout=p.get("layout", "auto"),
    ),
    "media.plan_and_fetch_broll": lambda p: plan_and_fetch_broll(
        segments=_resolve_segments(p),
        interval_sec=float(p.get("intervalSec", 7.0)),
        slot_duration_sec=float(p.get("slotDurationSec", 3.5)),
        max_slots=int(p.get("maxSlots", 10)),
        local_library_dirs=p.get("localLibraryDirs"),
        stock_provider=p.get("stockProvider", "auto"),
        orientation=p.get("orientation", "landscape"),
        pexels_api_key=p.get("pexelsApiKey"),
        pixabay_api_key=p.get("pixabayApiKey"),
        start_sec=p.get("startSec"),
        end_sec=p.get("endSec"),
        custom_queries=p.get("customQueries"),
    ),
    "media.generate_animated_captions": lambda p: generate_animated_captions(
        words=_resolve_words(p),
        style=p.get("style", "hormozi_pop"),
        width=int(p.get("width", 1080)),
        height=int(p.get("height", 1920)),
        fps=float(p.get("fps", 30.0)),
        max_words_per_line=int(p.get("maxWordsPerLine", 3)),
        auto_emoji=bool(p.get("autoEmoji", True)),
        uppercase=bool(p.get("uppercase", True)),
        margin_v=p.get("marginV"),
        font_name=p.get("fontName"),
        font_size=p.get("fontSize"),
        primary_color_hex=p.get("primaryColorHex"),
        highlight_color_hex=p.get("highlightColorHex"),
        outline_color_hex=p.get("outlineColorHex"),
        render_mov=bool(p.get("renderMov", True)),
        output_dir=p.get("outputDir"),
    ),
    "media.detect_bad_takes": lambda p: detect_bad_takes(
        segments=_resolve_segments(p),
        words=(
            p.get("words")
            if p.get("words") is not None
            else (load_transcript_file(p["transcriptPath"]).get("words", []) if p.get("transcriptPath") else None)
        ),
        similarity_threshold=float(p.get("similarityThreshold", 0.50)),
        max_gap_sec=float(p.get("maxGapSec", 18.0)),
        lookahead_segments=int(p.get("lookaheadSegments", 4)),
        custom_retake_cues=p.get("customRetakeCues"),
        padding_before_sec=float(p.get("paddingBeforeSec", 0.08)),
        padding_after_sec=float(p.get("paddingAfterSec", 0.10)),
        duration_sec=p.get("durationSec"),
    ),
    "media.detect_filler_words": lambda p: detect_filler_words(
        words=_resolve_words(p),
        custom_fillers=p.get("customFillers"),
        duration_sec=p.get("durationSec"),
    ),
    "media.score_viral_candidates": lambda p: score_viral_candidates(
        segments=_resolve_segments(p),
        min_duration_sec=float(p.get("minDurationSec", 20.0)),
        max_duration_sec=float(p.get("maxDurationSec", 65.0)),
        top_k=int(p.get("topK", 5)),
    ),
    "media.build_stringout_plan": lambda p: build_stringout_plan(
        segments=_resolve_segments(p),
        topic_keywords=p.get("topicKeywords"),
        target_duration_sec=float(p.get("targetDurationSec", 90.0)),
        hook_range=p.get("hookRange"),
        exclude_ranges=p.get("excludeRanges"),
        ordered_ranges=p.get("orderedRanges"),
    ),
    "media.resolve_sfx": lambda p: resolve_sfx_asset(
        sfx_type=p.get("sfxType", "whoosh"),
        sfx_dirs=p.get("sfxDirs"),
    ),
    "media.compute_color_match": lambda p: compute_color_match(
        reference_path=p["referencePath"],
        target_path=p["targetPath"],
        ref_time_sec=p.get("refTimeSec"),
        target_time_sec=p.get("targetTimeSec"),
    ),
    "media.build_publish_package": lambda p: build_publish_package(
        file_path=p["filePath"],
        segments=(
            p.get("segments")
            if p.get("segments")
            else (load_transcript_file(p["transcriptPath"]).get("segments", []) if p.get("transcriptPath") else None)
        ),
        title_hint=p.get("titleHint"),
        target_chapters=int(p.get("targetChapters", 6)),
        thumbnail_count=int(p.get("thumbnailCount", 3)),
        output_dir=p.get("outputDir"),
    ),
    "media.extract_style_dna": lambda p: extract_style_dna(
        snapshot=p["snapshot"],
        transcript_words=(
            p.get("words")
            if p.get("words")
            else (load_transcript_file(p["transcriptPath"]).get("words", []) if p.get("transcriptPath") else None)
        ),
    ),
    "media.diff_style_snapshots": lambda p: diff_style_snapshots(
        before_snapshot=p["beforeSnapshot"],
        after_snapshot=p["afterSnapshot"],
        user_notes=p.get("userNotes"),
    ),
    "media.merge_style_profile": lambda p: merge_style_profile(
        existing=p.get("existing"),
        new_dna=p["newDna"],
        diff_result=p.get("diffResult"),
        profile_meta=p.get("profileMeta"),
    ),
    "media.generate_fcpxml": lambda p: generate_premiere_xmeml(
        media_path=p["mediaPath"],
        keep_ranges=p["keepRanges"],
        sequence_name=p.get("sequenceName", "AI_Assembly"),
        width=p.get("width"),
        height=p.get("height"),
        fps=p.get("fps"),
        output_path=p.get("outputPath"),
    ),
    "media.extract_frames": lambda p: extract_frames(
        file_path=p["filePath"],
        timestamps_sec=[float(x) for x in p["timestampsSec"]],
        max_width=int(p.get("maxWidth", 768)),
        draw_safe_zones=bool(p.get("drawSafeZones", False)),
        contact_sheet=bool(p.get("contactSheet", True)),
    ),
}


def dispatch_request(raw_line: str) -> dict[str, Any]:
    try:
        req = json.loads(raw_line)
    except Exception as exc:
        return {"jsonrpc": "2.0", "id": None, "ok": False, "error": f"Invalid JSON request: {exc}"}
    if not isinstance(req, dict):
        return {"jsonrpc": "2.0", "id": None, "ok": False, "error": "Request must be a JSON object"}
    req_id = req.get("id")
    method = req.get("method")
    params = req.get("params") or {}
    if method not in METHODS:
        return {"jsonrpc": "2.0", "id": req_id, "ok": False, "error": f"Unknown method: {method}"}
    try:
        result = METHODS[method](params)
        return {"jsonrpc": "2.0", "id": req_id, "ok": True, "data": result}
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        return {"jsonrpc": "2.0", "id": req_id, "ok": False, "error": str(exc)}


def main() -> None:
    for line in sys.stdin:
        stripped = line.strip()
        if not stripped:
            continue
        resp = dispatch_request(stripped)
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()

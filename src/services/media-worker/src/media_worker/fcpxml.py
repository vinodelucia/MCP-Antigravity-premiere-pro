"""Premiere-native FCP7 XML (xmeml v4) generator for fast mass-cut timeline assembly."""

from __future__ import annotations

import os
import urllib.parse
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from .cache import get_artifacts_dir
from .ffmpeg_utils import probe_media


def _path_to_file_url(file_path: str) -> str:
    resolved = Path(file_path).resolve().as_posix()
    if not resolved.startswith("/"):
        resolved = "/" + resolved
    return "file://localhost" + urllib.parse.quote(resolved, safe="/:")


def generate_premiere_xmeml(
    media_path: str,
    keep_ranges: list[dict[str, float]],
    sequence_name: str = "AI_Assembly",
    width: int | None = None,
    height: int | None = None,
    fps: float | None = None,
    output_path: str | None = None,
) -> dict[str, Any]:
    if not os.path.exists(media_path):
        raise FileNotFoundError(f"Media file not found: {media_path}")
    if not keep_ranges:
        raise ValueError("keep_ranges cannot be empty.")

    info = probe_media(media_path)
    v_info = info.get("video") or {}
    a_info = info.get("audio") or {}

    seq_w = int(width or v_info.get("width") or 1920)
    seq_h = int(height or v_info.get("height") or 1080)
    seq_fps = float(fps or v_info.get("fps") or 30.0)
    timebase = max(1, int(round(seq_fps)))
    ntsc = "TRUE" if abs(seq_fps - round(seq_fps)) > 0.01 else "FALSE"
    src_total_frames = max(1, int(round(float(info["durationSec"]) * seq_fps)))
    sample_rate = int(a_info.get("sampleRate") or 48000)

    file_url = escape(_path_to_file_url(media_path))
    file_name = escape(Path(media_path).name)
    safe_seq_name = escape(sequence_name)

    video_clips_xml: list[str] = []
    audio_clips_xml: list[str] = []
    timeline_cursor = 0
    total_kept_sec = 0.0

    for idx, rng in enumerate(keep_ranges, start=1):
        in_sec = max(0.0, float(rng["startSec"]))
        out_sec = max(in_sec + 0.04, float(rng["endSec"]))
        in_f = int(round(in_sec * seq_fps))
        out_f = int(round(out_sec * seq_fps))
        dur_f = max(1, out_f - in_f)
        start_f = timeline_cursor
        end_f = start_f + dur_f
        timeline_cursor = end_f
        total_kept_sec += dur_f / seq_fps

        file_block = (
            f'<file id="master-file-1">'
            f'<name>{file_name}</name>'
            f'<pathurl>{file_url}</pathurl>'
            f'<rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>'
            f'<duration>{src_total_frames}</duration>'
            f'<media>'
            f'<video><samplecharacteristics><rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>'
            f'<width>{seq_w}</width><height>{seq_h}</height></samplecharacteristics></video>'
            f'<audio><samplecharacteristics><depth>16</depth><samplerate>{sample_rate}</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>'
            f'</media>'
            f'</file>'
            if idx == 1
            else '<file id="master-file-1"/>'
        )

        video_clips_xml.append(
            f"""          <clipitem id="vclip-{idx}">
            <name>{file_name}</name>
            <enabled>TRUE</enabled>
            <duration>{src_total_frames}</duration>
            <rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>
            <start>{start_f}</start>
            <end>{end_f}</end>
            <in>{in_f}</in>
            <out>{out_f}</out>
            {file_block}
            <link><linkclipref>vclip-{idx}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>{idx}</clipindex></link>
            <link><linkclipref>aclip-{idx}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>{idx}</clipindex></link>
          </clipitem>"""
        )

        audio_clips_xml.append(
            f"""          <clipitem id="aclip-{idx}">
            <name>{file_name}</name>
            <enabled>TRUE</enabled>
            <duration>{src_total_frames}</duration>
            <rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>
            <start>{start_f}</start>
            <end>{end_f}</end>
            <in>{in_f}</in>
            <out>{out_f}</out>
            <file id="master-file-1"/>
            <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>
            <link><linkclipref>vclip-{idx}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>{idx}</clipindex></link>
            <link><linkclipref>aclip-{idx}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>{idx}</clipindex></link>
          </clipitem>"""
        )

    xml_text = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="seq-1">
    <name>{safe_seq_name}</name>
    <duration>{timeline_cursor}</duration>
    <rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate><timebase>{timebase}</timebase><ntsc>{ntsc}</ntsc></rate>
            <width>{seq_w}</width>
            <height>{seq_h}</height>
            <anamorphic>FALSE</anamorphic>
            <pixelaspectratio>square</pixelaspectratio>
            <fielddominance>none</fielddominance>
          </samplecharacteristics>
        </format>
        <track>
{chr(10).join(video_clips_xml)}
        </track>
      </video>
      <audio>
        <numOutputChannels>2</numOutputChannels>
        <format>
          <samplecharacteristics>
            <depth>16</depth>
            <samplerate>{sample_rate}</samplerate>
          </samplecharacteristics>
        </format>
        <track>
{chr(10).join(audio_clips_xml)}
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
"""
    # Validate XML well-formedness before writing
    ET.fromstring(xml_text)

    if output_path:
        target = Path(output_path)
        target.parent.mkdir(parents=True, exist_ok=True)
    else:
        xml_dir = get_artifacts_dir() / "xml"
        xml_dir.mkdir(parents=True, exist_ok=True)
        slug = "".join(c if c.isalnum() or c in "-_" else "_" for c in sequence_name)[:40]
        target = xml_dir / f"{slug}_{uuid.uuid4().hex[:6]}.xml"

    target.write_text(xml_text, encoding="utf-8")
    return {
        "xmlPath": str(target),
        "sequenceName": sequence_name,
        "clipCount": len(keep_ranges),
        "totalFrames": timeline_cursor,
        "durationSec": round(total_kept_sec, 3),
        "width": seq_w,
        "height": seq_h,
        "fps": seq_fps,
    }

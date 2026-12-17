"""Computer Vision: scene detection, YuNet + Saliency/Motion Smart Reframe, and frame inspection."""

from __future__ import annotations

import base64
import math
import os
import urllib.request
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .cache import get_artifacts_dir, get_data_root

YUNET_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
YUNET_FILENAME = "face_detection_yunet_2023mar.onnx"


def _resolve_yunet_model(allow_download: bool = False) -> str | None:
    pkg_model = Path(__file__).resolve().parents[2] / "models" / YUNET_FILENAME
    if pkg_model.exists() and pkg_model.stat().st_size > 10_000:
        return str(pkg_model)

    user_model = get_data_root() / "models" / YUNET_FILENAME
    if user_model.exists() and user_model.stat().st_size > 10_000:
        return str(user_model)

    if allow_download:
        try:
            user_model.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(YUNET_URL, str(user_model))
            if user_model.exists() and user_model.stat().st_size > 10_000:
                return str(user_model)
        except Exception:
            pass
    return None


def detect_scenes(file_path: str, threshold: float = 0.38, sample_fps: float = 4.0) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {file_path}")

    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    step = max(1, int(round(src_fps / max(0.5, sample_fps))))

    prev_hist = None
    cuts: list[dict[str, float]] = []
    frame_idx = 0

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if frame_idx % step == 0:
                small = cv2.resize(frame, (160, 90))
                hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
                hist = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
                cv2.normalize(hist, hist)
                if prev_hist is not None:
                    corr = cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL)
                    diff_score = max(0.0, 1.0 - float(corr))
                    if diff_score >= threshold:
                        cuts.append(
                            {
                                "timeSec": round(frame_idx / src_fps, 3),
                                "score": round(diff_score, 3),
                            }
                        )
                prev_hist = hist
            frame_idx += 1
    finally:
        cap.release()

    return {
        "filePath": file_path,
        "durationSec": round(total_frames / src_fps, 3) if src_fps > 0 else 0.0,
        "sceneCutCount": len(cuts),
        "sceneCuts": cuts,
    }


def _douglas_peucker(points: list[tuple[float, float, float]], eps: float) -> list[tuple[float, float, float]]:
    if len(points) <= 2:
        return points

    t0, x0, y0 = points[0]
    t1, x1, y1 = points[-1]
    dt = max(1e-6, t1 - t0)

    max_err = -1.0
    split_idx = 0
    for i in range(1, len(points) - 1):
        ti, xi, yi = points[i]
        alpha = (ti - t0) / dt
        px = x0 + alpha * (x1 - x0)
        py = y0 + alpha * (y1 - y0)
        err = math.hypot(xi - px, yi - py)
        if err > max_err:
            max_err = err
            split_idx = i

    if max_err > eps:
        left = _douglas_peucker(points[: split_idx + 1], eps)
        right = _douglas_peucker(points[split_idx:], eps)
        return left[:-1] + right
    return [points[0], points[-1]]


def _saliency_motion_centroid(
    frame_small: np.ndarray, prev_gray: np.ndarray | None
) -> tuple[float, float, np.ndarray]:
    gray = cv2.cvtColor(frame_small, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape

    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    edge_mag = np.sqrt(gx**2 + gy**2)

    if prev_gray is not None:
        motion = cv2.absdiff(gray, prev_gray).astype(np.float32)
        sal = 0.7 * motion + 0.3 * edge_mag
    else:
        sal = edge_mag

    # Suppress tiny noise so stationary background doesn't pull centroid toward center
    thresh = float(np.percentile(sal, 85))
    mask = np.where(sal >= max(8.0, thresh), sal, 0.0)
    total = float(mask.sum())
    if total <= 1e-3:
        return 0.5, 0.5, gray

    ys, xs = np.mgrid[0:h, 0:w]
    cx = float((xs * mask).sum() / total) / float(w)
    cy = float((ys * mask).sum() / total) / float(h)
    return max(0.05, min(0.95, cx)), max(0.05, min(0.95, cy)), gray


def smart_reframe_track(
    file_path: str,
    target_aspect: str = "9:16",
    target_width: int | None = None,
    target_height: int | None = None,
    analysis_fps: float = 6.0,
    smoothing: float = 0.28,
    deadzone: float = 0.04,
    extra_zoom_pct: float = 0.0,
    keyframe_epsilon: float = 0.012,
    use_yunet: bool = True,
    start_sec: float | None = None,
    end_sec: float | None = None,
    layout: str = "auto",
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    aspect_defaults = {
        "9:16": (1080, 1920),
        "1:1": (1080, 1080),
        "4:5": (1080, 1350),
        "16:9": (1920, 1080),
    }
    tw, th = aspect_defaults.get(target_aspect, (1080, 1920))
    if target_width:
        tw = int(target_width)
    if target_height:
        th = int(target_height)

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {file_path}")

    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1920)
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1080)
    src_fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    full_duration = (total_frames / src_fps) if src_fps > 0 else 0.0
    win_start = max(0.0, float(start_sec)) if start_sec is not None else 0.0
    win_end = min(full_duration, float(end_sec)) if (end_sec is not None and full_duration > 0) else (float(end_sec) if end_sec is not None else full_duration)
    if win_start > 0.0:
        cap.set(cv2.CAP_PROP_POS_MSEC, win_start * 1000.0)
    step = max(1, int(round(src_fps / max(1.0, analysis_fps))))

    # Full-frame fill scaling: NEVER leaves black bars on any edge
    base_scale_ratio = max(tw / float(src_w), th / float(src_h)) * (1.0 + max(0.0, extra_zoom_pct) / 100.0)
    scale_pct = round(base_scale_ratio * 100.0, 3)
    scaled_w = src_w * base_scale_ratio
    scaled_h = src_h * base_scale_ratio

    max_dx_norm = max(0.0, (scaled_w - tw) / (2.0 * tw))
    max_dy_norm = max(0.0, (scaled_h - th) / (2.0 * th))

    # Initialize YuNet if available
    detector = None
    detector_mode = "saliency_motion"
    det_w, det_h = 320, max(180, int(round(320 * (src_h / float(src_w)))))
    if use_yunet and hasattr(cv2, "FaceDetectorYN"):
        model_path = _resolve_yunet_model(allow_download=False)
        if model_path:
            try:
                detector = cv2.FaceDetectorYN.create(model_path, "", (det_w, det_h), 0.62, 0.3, 50)
                detector_mode = "yunet+saliency_fallback"
            except Exception:
                detector = None

    raw_points: list[tuple[float, float, float]] = []
    raw_top_points: list[tuple[float, float, float]] = []
    raw_bot_points: list[tuple[float, float, float]] = []
    face_hits = 0
    two_face_hits = 0
    sampled = 0
    prev_hist = None
    prev_gray = None
    cur_fx, cur_fy = 0.5, 0.5
    cur_top_fx, cur_top_fy = 0.28, 0.42
    cur_bot_fx, cur_bot_fy = 0.72, 0.42
    frame_idx = 0
    scene_cuts: list[float] = []

    half_h = th * 0.5
    split_scale_ratio = max(tw / float(src_w), half_h / float(src_h)) * (1.0 + max(0.0, extra_zoom_pct) / 100.0)
    split_scale_pct = round(split_scale_ratio * 100.0, 3)
    split_scaled_w = src_w * split_scale_ratio
    split_scaled_h = src_h * split_scale_ratio
    split_max_dx = max(0.0, (split_scaled_w - tw) / (2.0 * tw))
    split_max_dy = max(0.0, (split_scaled_h - half_h) / (2.0 * th))

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            t_abs = win_start + (frame_idx / src_fps)
            if end_sec is not None and t_abs > win_end + (0.5 / src_fps):
                break
            if frame_idx % step == 0:
                sampled += 1
                t_sec = max(0.0, t_abs - win_start)
                small = cv2.resize(frame, (det_w, det_h))

                # Detect scene cut to snap tracker instantaneously instead of panning across cuts
                hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
                hist = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
                cv2.normalize(hist, hist)
                is_cut = False
                if prev_hist is not None:
                    corr = cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL)
                    if (1.0 - float(corr)) >= 0.42:
                        is_cut = True
                        scene_cuts.append(round(t_sec, 3))
                prev_hist = hist

                fx, fy = None, None
                top_fx, top_fy = None, None
                bot_fx, bot_fy = None, None
                if detector is not None:
                    _, faces = detector.detect(small)
                    if faces is not None and len(faces) > 0:
                        best_score = -1.0
                        confident_faces: list[tuple[float, float, float, float]] = []
                        for f in faces:
                            bx, by, bw, bh = float(f[0]), float(f[1]), float(f[2]), float(f[3])
                            conf = float(f[14])
                            cx = (bx + bw * 0.5) / det_w
                            # Slight upper-bias toward eyes/nose level for vertical composition
                            cy = (by + bh * 0.42) / det_h
                            area = (bw * bh) / float(det_w * det_h)
                            if conf >= 0.62 and area >= 0.004:
                                confident_faces.append((area * conf, cx, cy, conf))
                            dist_prev = math.hypot(cx - cur_fx, cy - cur_fy)
                            continuity = 1.0 if is_cut else max(0.4, 1.2 - dist_prev)
                            score = area * conf * continuity
                            if score > best_score:
                                best_score = score
                                fx, fy = cx, cy
                        if fx is not None:
                            face_hits += 1
                        if len(confident_faces) >= 2:
                            confident_faces.sort(key=lambda item: item[0], reverse=True)
                            f1, f2 = confident_faces[0], confident_faces[1]
                            if abs(f1[1] - f2[1]) >= 0.18:
                                two_face_hits += 1
                                left_f, right_f = (f1, f2) if f1[1] <= f2[1] else (f2, f1)
                                top_fx, top_fy = left_f[1], left_f[2]
                                bot_fx, bot_fy = right_f[1], right_f[2]

                if fx is None or fy is None:
                    fx, fy, prev_gray = _saliency_motion_centroid(small, prev_gray)
                else:
                    prev_gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

                if is_cut or sampled == 1:
                    cur_fx, cur_fy = fx, fy
                else:
                    if abs(fx - cur_fx) > deadzone:
                        cur_fx = cur_fx + smoothing * (fx - cur_fx)
                    if abs(fy - cur_fy) > deadzone:
                        cur_fy = cur_fy + smoothing * (fy - cur_fy)

                # Convert subject normalized position in source -> Premiere Motion.Position normalized in target sequence
                pos_x_norm = 0.5 + (0.5 - cur_fx) * (scaled_w / float(tw))
                pos_y_norm = 0.5 + (0.5 - cur_fy) * (scaled_h / float(th))
                pos_x_norm = max(0.5 - max_dx_norm, min(0.5 + max_dx_norm, pos_x_norm))
                pos_y_norm = max(0.5 - max_dy_norm, min(0.5 + max_dy_norm, pos_y_norm))

                raw_points.append((round(t_sec, 3), round(pos_x_norm, 4), round(pos_y_norm, 4)))

                # Split-screen dual trajectories (left person -> top panel y=0.25, right person -> bottom panel y=0.75)
                tfx = top_fx if top_fx is not None else cur_top_fx
                tfy = top_fy if top_fy is not None else cur_top_fy
                bfx = bot_fx if bot_fx is not None else cur_bot_fx
                bfy = bot_fy if bot_fy is not None else cur_bot_fy
                if is_cut or sampled == 1:
                    cur_top_fx, cur_top_fy = tfx, tfy
                    cur_bot_fx, cur_bot_fy = bfx, bfy
                else:
                    if abs(tfx - cur_top_fx) > deadzone:
                        cur_top_fx += smoothing * (tfx - cur_top_fx)
                    if abs(tfy - cur_top_fy) > deadzone:
                        cur_top_fy += smoothing * (tfy - cur_top_fy)
                    if abs(bfx - cur_bot_fx) > deadzone:
                        cur_bot_fx += smoothing * (bfx - cur_bot_fx)
                    if abs(bfy - cur_bot_fy) > deadzone:
                        cur_bot_fy += smoothing * (bfy - cur_bot_fy)

                top_px = 0.5 + (0.5 - cur_top_fx) * (split_scaled_w / float(tw))
                top_py = 0.25 + (0.5 - cur_top_fy) * (split_scaled_h / float(th))
                top_px = max(0.5 - split_max_dx, min(0.5 + split_max_dx, top_px))
                top_py = max(0.25 - split_max_dy, min(0.25 + split_max_dy, top_py))

                bot_px = 0.5 + (0.5 - cur_bot_fx) * (split_scaled_w / float(tw))
                bot_py = 0.75 + (0.5 - cur_bot_fy) * (split_scaled_h / float(th))
                bot_px = max(0.5 - split_max_dx, min(0.5 + split_max_dx, bot_px))
                bot_py = max(0.75 - split_max_dy, min(0.75 + split_max_dy, bot_py))

                raw_top_points.append((round(t_sec, 3), round(top_px, 4), round(top_py, 4)))
                raw_bot_points.append((round(t_sec, 3), round(bot_px, 4), round(bot_py, 4)))
            frame_idx += 1
    finally:
        cap.release()

    simplified = _douglas_peucker(raw_points, keyframe_epsilon) if raw_points else [(0.0, 0.5, 0.5)]
    keyframes = [
        {
            "timeSec": pt[0],
            "positionNormalized": [pt[1], pt[2]],
            "positionPixels": [round(pt[1] * tw, 1), round(pt[2] * th, 1)],
            "interpolation": "bezier",
        }
        for pt in simplified
    ]

    two_face_ratio = round(two_face_hits / float(max(1, sampled)), 3)
    can_split = target_aspect in ("9:16", "4:5")
    resolved_layout = (
        "split_screen"
        if (layout == "split_screen" and can_split)
        or (layout == "auto" and can_split and two_face_ratio >= 0.35)
        else "single"
    )

    split_screen_payload = None
    if resolved_layout == "split_screen":
        simp_top = _douglas_peucker(raw_top_points, keyframe_epsilon) if raw_top_points else [(0.0, 0.5, 0.25)]
        simp_bot = _douglas_peucker(raw_bot_points, keyframe_epsilon) if raw_bot_points else [(0.0, 0.5, 0.75)]
        split_screen_payload = {
            "scalePercent": split_scale_pct,
            "zeroBlackBarsGuaranteed": True,
            "topPanel": {
                "cropBottomPct": 50.0,
                "keyframes": [
                    {
                        "timeSec": pt[0],
                        "positionNormalized": [pt[1], pt[2]],
                        "positionPixels": [round(pt[1] * tw, 1), round(pt[2] * th, 1)],
                        "interpolation": "bezier",
                    }
                    for pt in simp_top
                ],
            },
            "bottomPanel": {
                "cropTopPct": 50.0,
                "keyframes": [
                    {
                        "timeSec": pt[0],
                        "positionNormalized": [pt[1], pt[2]],
                        "positionPixels": [round(pt[1] * tw, 1), round(pt[2] * th, 1)],
                        "interpolation": "bezier",
                    }
                    for pt in simp_bot
                ],
            },
        }

    return {
        "filePath": file_path,
        "sourceWidth": src_w,
        "sourceHeight": src_h,
        "targetAspect": target_aspect,
        "targetWidth": tw,
        "targetHeight": th,
        "requestedLayout": layout,
        "resolvedLayout": resolved_layout,
        "twoFaceRatio": two_face_ratio,
        "windowStartSec": round(win_start, 3),
        "windowEndSec": round(win_end, 3),
        "durationSec": round(max(0.0, win_end - win_start), 3) if src_fps > 0 else 0.0,
        "scalePercent": scale_pct,
        "detectorMode": detector_mode,
        "sampledFrames": sampled,
        "faceDetections": face_hits,
        "sceneCuts": scene_cuts,
        "rawPointsCount": len(raw_points),
        "keyframeCount": len(keyframes),
        "boundsCheck": {
            "maxDxNorm": round(max_dx_norm, 4),
            "maxDyNorm": round(max_dy_norm, 4),
            "zeroBlackBarsGuaranteed": True,
        },
        "keyframes": keyframes,
        "splitScreen": split_screen_payload,
    }


def _draw_safe_zones_overlay(img: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    out = img.copy()
    # Standard 9:16 Reels / TikTok / Shorts safe margins
    top_y = int(h * 0.14)
    bottom_y = int(h * 0.72)
    right_x = int(w * 0.84)
    cv2.rectangle(out, (int(w * 0.05), top_y), (right_x, bottom_y), (0, 255, 180), 2)
    cv2.putText(out, "SAFE ZONE", (int(w * 0.06), max(24, top_y - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 180), 2)
    return out


def _compose_contact_sheet(images: list[tuple[float, np.ndarray]], max_width: int) -> np.ndarray:
    cols = 2 if len(images) >= 2 else 1
    rows = math.ceil(len(images) / float(cols))
    tile_w = max(240, max_width // cols)
    first_h, first_w = images[0][1].shape[:2]
    tile_h = max(135, int(round(first_h * (tile_w / float(first_w)))))
    canvas = np.zeros((rows * tile_h, cols * tile_w, 3), dtype=np.uint8)

    for idx, (ts, img) in enumerate(images):
        r = idx // cols
        c = idx % cols
        resized = cv2.resize(img, (tile_w, tile_h), interpolation=cv2.INTER_AREA)
        cv2.putText(
            resized,
            f"t={ts:.2f}s",
            (10, 26),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7,
            (0, 255, 255),
            2,
        )
        y0, x0 = r * tile_h, c * tile_w
        canvas[y0 : y0 + tile_h, x0 : x0 + tile_w] = resized
    return canvas


def extract_frames(
    file_path: str,
    timestamps_sec: list[float],
    max_width: int = 768,
    draw_safe_zones: bool = False,
    contact_sheet: bool = True,
) -> dict[str, Any]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {file_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = total_frames / fps if fps > 0 else 0.0
    out_dir = get_artifacts_dir() / "frames"
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_frames: list[tuple[float, np.ndarray]] = []
    try:
        for ts in timestamps_sec:
            clamped = max(0.0, min(max(0.0, duration - 0.04), float(ts)))
            cap.set(cv2.CAP_PROP_POS_MSEC, clamped * 1000.0)
            ret, frame = cap.read()
            if not ret:
                continue
            h, w = frame.shape[:2]
            if w > max_width:
                new_h = int(round(h * (max_width / float(w))))
                frame = cv2.resize(frame, (max_width, new_h), interpolation=cv2.INTER_AREA)
            if draw_safe_zones:
                frame = _draw_safe_zones_overlay(frame)
            raw_frames.append((round(clamped, 3), frame))
    finally:
        cap.release()

    frames_out: list[dict[str, Any]] = []
    if contact_sheet and len(raw_frames) > 1:
        sheet = _compose_contact_sheet(raw_frames, max_width=max_width)
        ok, buf = cv2.imencode(".jpg", sheet, [cv2.IMWRITE_JPEG_QUALITY, 74])
        if ok:
            b64 = base64.b64encode(buf.tobytes()).decode("ascii")
            save_path = out_dir / f"contact_sheet_{len(raw_frames)}.jpg"
            save_path.write_bytes(buf.tobytes())
            frames_out.append(
                {
                    "timestampSec": raw_frames[0][0],
                    "timestampsSec": [ts for ts, _ in raw_frames],
                    "isContactSheet": True,
                    "width": int(sheet.shape[1]),
                    "height": int(sheet.shape[0]),
                    "mimeType": "image/jpeg",
                    "filePath": str(save_path),
                    "base64": b64,
                }
            )
    else:
        for idx, (ts, frame) in enumerate(raw_frames):
            ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 78])
            if not ok:
                continue
            b64 = base64.b64encode(buf.tobytes()).decode("ascii")
            save_path = out_dir / f"frame_{idx}_{int(round(ts * 1000))}ms.jpg"
            save_path.write_bytes(buf.tobytes())
            frames_out.append(
                {
                    "timestampSec": ts,
                    "isContactSheet": False,
                    "width": int(frame.shape[1]),
                    "height": int(frame.shape[0]),
                    "mimeType": "image/jpeg",
                    "filePath": str(save_path),
                    "base64": b64,
                }
            )

    return {"filePath": file_path, "frames": frames_out}


def _sample_color_stats(file_path: str, time_sec: float | None = None) -> dict[str, float]:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Media file not found: {file_path}")
    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {file_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = (total_frames / fps) if fps > 0 else 0.0

    if time_sec is not None:
        sample_ts = [max(0.0, float(time_sec))]
    elif duration > 1.0:
        sample_ts = [duration * 0.2, duration * 0.5, duration * 0.8]
    else:
        sample_ts = [0.0]

    l_means, l_stds, a_means, b_means, s_means = [], [], [], [], []
    try:
        for ts in sample_ts:
            cap.set(cv2.CAP_PROP_POS_MSEC, ts * 1000.0)
            ret, frame = cap.read()
            if not ret:
                continue
            small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
            lab = cv2.cvtColor(small, cv2.COLOR_BGR2LAB).astype(np.float32)
            hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV).astype(np.float32)
            l_means.append(float(np.mean(lab[:, :, 0])))
            l_stds.append(float(np.std(lab[:, :, 0])))
            a_means.append(float(np.mean(lab[:, :, 1])))
            b_means.append(float(np.mean(lab[:, :, 2])))
            s_means.append(float(np.mean(hsv[:, :, 1])))
    finally:
        cap.release()

    if not l_means:
        raise RuntimeError(f"Could not read frames for color stats: {file_path}")

    return {
        "lMean": round(float(np.median(l_means)), 3),
        "lStd": round(float(np.median(l_stds)), 3),
        "aMean": round(float(np.median(a_means)), 3),
        "bMean": round(float(np.median(b_means)), 3),
        "sMean": round(float(np.median(s_means)), 3),
    }


def compute_color_match(
    reference_path: str,
    target_path: str,
    ref_time_sec: float | None = None,
    target_time_sec: float | None = None,
) -> dict[str, Any]:
    ref = _sample_color_stats(reference_path, ref_time_sec)
    tgt = _sample_color_stats(target_path, target_time_sec)

    def _clamp(v: float, lo: float, hi: float) -> float:
        return round(max(lo, min(hi, v)), 2)

    recommended = {
        "exposure": _clamp((ref["lMean"] - tgt["lMean"]) / 38.0, -2.0, 2.0),
        "contrast": _clamp((ref["lStd"] - tgt["lStd"]) * 1.4, -35.0, 35.0),
        "temperature": _clamp((ref["bMean"] - tgt["bMean"]) * 1.8, -40.0, 40.0),
        "tint": _clamp((ref["aMean"] - tgt["aMean"]) * 1.8, -30.0, 30.0),
        "saturation": _clamp(100.0 + (ref["sMean"] - tgt["sMean"]) * 0.7, 70.0, 135.0),
    }

    return {
        "referencePath": reference_path,
        "targetPath": target_path,
        "referenceStats": ref,
        "targetStats": tgt,
        "recommendedLumetri": recommended,
    }

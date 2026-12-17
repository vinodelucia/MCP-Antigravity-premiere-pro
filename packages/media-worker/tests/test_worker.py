"""End-to-end unittest suite for media-worker."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SRC_DIR))

from media_worker.audio_analysis import (
    analyze_loudness,
    analyze_podcast_speakers,
    detect_beats,
    detect_black_frames,
    detect_silences,
    sync_multicam_audio,
)
from media_worker.broll import plan_and_fetch_broll
from media_worker.captions import generate_animated_captions
from media_worker.fcpxml import generate_premiere_xmeml
from media_worker.ffmpeg_utils import probe_media
from media_worker.hardware import detect_hardware_profile, estimate_job_cost
from media_worker.preprocess import preprocess_video
from media_worker.publish import build_publish_package
from media_worker.server import dispatch_request
from media_worker.sfx import resolve_sfx_asset
from media_worker.style_learning import diff_style_snapshots, extract_style_dna, merge_style_profile
from media_worker.viral import (
    build_stringout_plan,
    detect_bad_takes,
    detect_filler_words,
    score_viral_candidates,
)
from media_worker.vision import compute_color_match, detect_scenes, extract_frames, smart_reframe_track


def _create_synthetic_video(out_path: str) -> None:
    """Generates a 16:9 640x360 video with a moving subject + audio tone with silent gap."""
    # Video: bright rectangle moving from left to right over dark background + scene color change at 2.0s
    vf = (
        "drawbox=x='if(lt(t,2.0),80+t*180,460)':y=90:w=90:h=120:color=white@1.0:t=fill,"
        "eq=brightness='if(lt(t,2.0),0.0,-0.15)'"
    )
    # Audio: 0-1.2s tone, 1.2-2.2s silence, 2.2-3.5s tone
    af = "volume='if(between(t,1.2,2.2),0.0001,0.5)':eval=frame"
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=0x101828:s=640x360:r=30:d=3.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=44100:duration=3.5",
        "-vf",
        vf,
        "-af",
        af,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        out_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to synthesize test video: {proc.stderr}")


def _create_tone_wav(out_path: str, expr: str) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=330:sample_rate=16000:duration=4.5",
        "-af",
        expr,
        out_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to synthesize wav: {proc.stderr}")


class MediaWorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        os.environ["PREMIERE_STUDIO_DATA_DIR"] = cls.tmp_dir.name
        cls.video_path = os.path.join(cls.tmp_dir.name, "sample_16x9.mp4")
        _create_synthetic_video(cls.video_path)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp_dir.cleanup()

    def test_01_probe_and_silences_and_loudness(self) -> None:
        info = probe_media(self.video_path)
        self.assertEqual(info["video"]["width"], 640)
        self.assertEqual(info["video"]["height"], 360)
        self.assertGreater(info["durationSec"], 3.0)

        sil = detect_silences(self.video_path, threshold_db=-35.0, min_silence_sec=0.4)
        self.assertGreaterEqual(len(sil["silences"]), 1)
        self.assertGreaterEqual(len(sil["keepRanges"]), 2)
        self.assertGreater(sil["removedSeconds"], 0.4)

        loud = analyze_loudness(self.video_path, target_lufs=-14.0)
        self.assertIn("integratedLufs", loud)
        self.assertIn("recommendedGainDb", loud)

    def test_02_beats_and_podcast_speakers(self) -> None:
        beat_wav = os.path.join(self.tmp_dir.name, "beats.wav")
        _create_tone_wav(beat_wav, "volume='if(lt(mod(t,0.5),0.08),0.9,0.01)':eval=frame")
        beats = detect_beats(beat_wav)
        self.assertGreaterEqual(beats["beatCount"], 3)

        spk1 = os.path.join(self.tmp_dir.name, "spk1.wav")
        spk2 = os.path.join(self.tmp_dir.name, "spk2.wav")
        _create_tone_wav(spk1, "volume='if(lt(t,2.2),0.8,0.01)':eval=frame")
        _create_tone_wav(spk2, "volume='if(gte(t,2.2),0.8,0.01)':eval=frame")
        pod = analyze_podcast_speakers([spk1, spk2], min_shot_sec=1.0)
        self.assertGreaterEqual(len(pod["segments"]), 2)
        self.assertEqual(pod["segments"][0]["speakerIndex"], 0)
        self.assertEqual(pod["segments"][1]["speakerIndex"], 1)

    def test_03_smart_reframe_full_frame_no_black_bars(self) -> None:
        reframe = smart_reframe_track(self.video_path, target_aspect="9:16", analysis_fps=8.0)
        self.assertEqual(reframe["targetWidth"], 1080)
        self.assertEqual(reframe["targetHeight"], 1920)
        # 1920 / 360 * 100 = 533.333% (full vertical fill of 640x360 -> 1080x1920)
        self.assertAlmostEqual(reframe["scalePercent"], (1920.0 / 360.0) * 100.0, places=1)
        self.assertTrue(reframe["boundsCheck"]["zeroBlackBarsGuaranteed"])
        self.assertGreaterEqual(reframe["keyframeCount"], 2)

        max_dx = reframe["boundsCheck"]["maxDxNorm"]
        max_dy = reframe["boundsCheck"]["maxDyNorm"]
        for kf in reframe["keyframes"]:
            px, py = kf["positionNormalized"]
            self.assertGreaterEqual(px, 0.5 - max_dx - 1e-3)
            self.assertLessEqual(px, 0.5 + max_dx + 1e-3)
            self.assertGreaterEqual(py, 0.5 - max_dy - 1e-3)
            self.assertLessEqual(py, 0.5 + max_dy + 1e-3)

        # Verify scene detection + frame extraction (contact_sheet=True default returns 1 grid image, contact_sheet=False returns 2)
        scenes = detect_scenes(self.video_path, threshold=0.2)
        self.assertIn("sceneCuts", scenes)

        sheet = extract_frames(self.video_path, [0.5, 2.5], draw_safe_zones=True, contact_sheet=True)
        self.assertEqual(len(sheet["frames"]), 1)
        self.assertTrue(sheet["frames"][0]["isContactSheet"])
        self.assertTrue(os.path.exists(sheet["frames"][0]["filePath"]))

        frames = extract_frames(self.video_path, [0.5, 2.5], draw_safe_zones=True, contact_sheet=False)
        self.assertEqual(len(frames["frames"]), 2)
        self.assertTrue(os.path.exists(frames["frames"][0]["filePath"]))

    def test_04_animated_captions_all_styles_and_alpha_mov(self) -> None:
        words = [
            {"word": "Esse", "startSec": 0.1, "endSec": 0.35},
            {"word": "segredo", "startSec": 0.36, "endSec": 0.75},
            {"word": "viral", "startSec": 0.76, "endSec": 1.15},
            {"word": "muda", "startSec": 1.2, "endSec": 1.45},
            {"word": "tudo!", "startSec": 1.46, "endSec": 1.8},
        ]
        for style in ["hormozi_pop", "karaoke_highlight", "box_bounce", "minimal_editorial", "cinema_fade"]:
            res = generate_animated_captions(
                words=words,
                style=style,
                width=720,
                height=1280,
                fps=30.0,
                render_mov=(style == "hormozi_pop"),
            )
            self.assertTrue(os.path.exists(res["assPath"]))
            self.assertTrue(os.path.exists(res["srtPath"]))
            if style == "hormozi_pop":
                self.assertIsNotNone(res["movPath"])
                self.assertTrue(os.path.exists(res["movPath"]))
                mov_info = probe_media(res["movPath"])
                self.assertIn(mov_info["video"]["pixFmt"], ("yuva444p10le", "yuva444p12le", "argb"))

    def test_05_autorepeat_and_autoviral_and_jsonrpc(self) -> None:
        segments = [
            {"startSec": 0.0, "endSec": 2.0, "text": "Como editar videos muito mais rapido no"},
            {"startSec": 2.4, "endSec": 6.5, "text": "Como editar videos muito mais rapido no Premiere Pro!"},
            {"startSec": 6.8, "endSec": 25.5, "text": "O segredo nunca revelado de edicao rapida e usar atalhos e automacao inteligente para ganhar horas por semana com consistencia e qualidade profissional."},
        ]
        bad = detect_bad_takes(segments)
        self.assertEqual(bad["badTakeCount"], 1)
        self.assertEqual(bad["badTakes"][0]["segmentIndex"], 0)

        viral = score_viral_candidates(segments, min_duration_sec=15.0, max_duration_sec=60.0, top_k=3)
        self.assertGreaterEqual(viral["candidateCount"], 1)
        self.assertGreater(viral["candidates"][0]["score"], 20.0)

        rpc_res = dispatch_request(json.dumps({"jsonrpc": "2.0", "id": "t1", "method": "system.health", "params": {}}))
        self.assertTrue(rpc_res["ok"])
        self.assertTrue(rpc_res["data"]["ok"])

        # Verify transcriptPath disk loading saves tokens across bad_takes, viral, and captions
        tr_file = os.path.join(self.tmp_dir.name, "transcript_test.json")
        Path(tr_file).write_text(
            json.dumps(
                {
                    "segments": segments,
                    "words": [
                        {"word": "Como", "startSec": 0.1, "endSec": 0.4},
                        {"word": "editar", "startSec": 0.45, "endSec": 0.9},
                    ],
                }
            ),
            encoding="utf-8",
        )
        bad_disk = dispatch_request(json.dumps({"jsonrpc": "2.0", "id": "t2", "method": "media.detect_bad_takes", "params": {"transcriptPath": tr_file}}))
        self.assertTrue(bad_disk["ok"])
        self.assertEqual(bad_disk["data"]["badTakeCount"], 1)

        viral_disk = dispatch_request(json.dumps({"jsonrpc": "2.0", "id": "t3", "method": "media.score_viral_candidates", "params": {"transcriptPath": tr_file, "minDurationSec": 15.0}}))
        self.assertTrue(viral_disk["ok"])
        self.assertGreaterEqual(viral_disk["data"]["candidateCount"], 1)

        cap_disk = dispatch_request(json.dumps({"jsonrpc": "2.0", "id": "t4", "method": "media.generate_animated_captions", "params": {"transcriptPath": tr_file, "renderMov": False}}))
        self.assertTrue(cap_disk["ok"])
        self.assertEqual(cap_disk["data"]["cueCount"], 1)

    def test_06_v2_hardware_preprocess_fillers_sync_qc_fcpxml(self) -> None:
        hw = detect_hardware_profile()
        self.assertIn(hw["hardwareTier"], ("workstation", "mid-gpu", "cpu-laptop"))
        self.assertIn("preferredEncoder", hw)

        est_complex = estimate_job_cost("viral_curation", duration_sec=1800, current_model="Hydrogen Low", hardware_profile=hw)
        self.assertTrue(est_complex["requiresUserApproval"])
        est_cheap = estimate_job_cost("phrase_cut", duration_sec=60, current_model="Hydrogen Low", hardware_profile=hw)
        self.assertFalse(est_cheap["requiresUserApproval"])

        pre = preprocess_video(self.video_path, include_topic_sample=False)
        self.assertTrue(os.path.exists(pre["preprocessPath"]))
        self.assertIn("silencesSummary", pre)
        pre_cached = preprocess_video(self.video_path, include_topic_sample=False)
        self.assertTrue(pre_cached["fromCache"])

        # AutoFiller + Stringout
        words = [
            {"word": "Hoje", "startSec": 0.1, "endSec": 0.4},
            {"word": "ééé", "startSec": 0.5, "endSec": 0.9},
            {"word": "vamos", "startSec": 1.0, "endSec": 1.4},
            {"word": "tipo", "startSec": 1.5, "endSec": 1.8},
            {"word": "editar", "startSec": 1.9, "endSec": 2.4},
        ]
        fillers = detect_filler_words(words, duration_sec=3.0)
        self.assertEqual(fillers["fillerCount"], 2)
        self.assertGreaterEqual(len(fillers["keepRanges"]), 2)

        segs = [
            {"startSec": 0.0, "endSec": 5.0, "text": "Introducao geral do podcast."},
            {"startSec": 5.0, "endSec": 12.0, "text": "Capital de giro liquido explica a liquidez da empresa."},
            {"startSec": 12.0, "endSec": 18.0, "text": "Comentarios diversos finais."},
        ]
        stringout = build_stringout_plan(segs, topic_keywords=["capital", "giro"], target_duration_sec=8.0)
        self.assertGreaterEqual(stringout["selectedCount"], 1)
        self.assertTrue(any("Capital" in s["text"] for s in stringout["selectedSegments"]))

        # Multi-cam audio sync with exact 0.75s offset
        ref_wav = os.path.join(self.tmp_dir.name, "cam_a.wav")
        delayed_wav = os.path.join(self.tmp_dir.name, "cam_b.wav")
        _create_tone_wav(ref_wav, "volume='if(between(t,1.00,1.40)+between(t,2.50,2.80),0.9,0.01)':eval=frame")
        _create_tone_wav(delayed_wav, "volume='if(between(t,1.75,2.15)+between(t,3.25,3.55),0.9,0.01)':eval=frame")
        sync = sync_multicam_audio([ref_wav, delayed_wav], max_offset_sec=5.0)
        self.assertAlmostEqual(abs(sync["tracks"][1]["offsetSec"]), 0.75, delta=0.05)

        # Black frames QC + Premiere xmeml v4 XML generation
        bf = detect_black_frames(self.video_path)
        self.assertIn("blackSegmentCount", bf)

        xml_res = generate_premiere_xmeml(
            self.video_path,
            keep_ranges=[{"startSec": 0.0, "endSec": 1.2}, {"startSec": 2.2, "endSec": 3.4}],
            sequence_name="Test XML Cut",
        )
        self.assertTrue(os.path.exists(xml_res["xmlPath"]))
        root = ET.parse(xml_res["xmlPath"]).getroot()
        self.assertEqual(root.tag, "xmeml")
        self.assertEqual(xml_res["clipCount"], 2)

    def test_07_windowed_reframe_silences_and_resilience(self) -> None:
        from media_worker.transcribe import _norm_tokens

        # Unicode accent folding for phrase matching
        self.assertEqual(_norm_tokens("Líquido gestão ação!"), ["liquido", "gestao", "acao"])

        # Windowed Smart Reframe emits relative keyframes starting at 0.0 and <= window duration
        win_reframe = smart_reframe_track(self.video_path, target_aspect="9:16", start_sec=1.0, end_sec=2.5, analysis_fps=8.0)
        self.assertEqual(win_reframe["windowStartSec"], 1.0)
        self.assertLessEqual(win_reframe["durationSec"], 1.6)
        self.assertGreaterEqual(win_reframe["keyframeCount"], 2)
        self.assertAlmostEqual(win_reframe["keyframes"][0]["timeSec"], 0.0, delta=0.15)
        self.assertLessEqual(win_reframe["keyframes"][-1]["timeSec"], 1.6)

        # Windowed silence detection (1.0s..2.5s contains the 1.2s..2.2s silent gap -> 0.2s..1.2s relative)
        win_sil = detect_silences(self.video_path, threshold_db=-35.0, min_silence_sec=0.4, start_sec=1.0, end_sec=2.5)
        self.assertGreaterEqual(len(win_sil["silences"]), 1)
        self.assertLessEqual(win_sil["durationSec"], 1.6)

        # Malformed JSON must return clean RPC error instead of crashing worker
        bad_json = dispatch_request("{not valid json")
        self.assertFalse(bad_json["ok"])
        self.assertIn("Invalid JSON", bad_json["error"])

    def test_08_split_screen_reframe_and_broll_planner(self) -> None:
        # 1. Split-screen 9:16 layout yields valid dual-panel geometry and zero black bars
        split = smart_reframe_track(
            self.video_path,
            target_aspect="9:16",
            layout="split_screen",
            analysis_fps=6.0,
        )
        self.assertEqual(split["requestedLayout"], "split_screen")
        self.assertEqual(split["resolvedLayout"], "split_screen")
        self.assertIsNotNone(split["splitScreen"])
        ss = split["splitScreen"]
        self.assertTrue(ss["zeroBlackBarsGuaranteed"])
        # Half height = 960; 960 / 360 * 100 = 266.667 vs width 1080 / 640 * 100 = 168.75 -> 266.667%
        self.assertAlmostEqual(ss["scalePercent"], (960.0 / 360.0) * 100.0, places=1)
        for kf in ss["topPanel"]["keyframes"]:
            self.assertLess(kf["positionNormalized"][1], 0.55)
        for kf in ss["bottomPanel"]["keyframes"]:
            self.assertGreater(kf["positionNormalized"][1], 0.45)

        # 2. Local B-Roll indexing, stopword filtering, and non-duplicate matching
        broll_dir = os.path.join(self.tmp_dir.name, "broll_lib")
        os.makedirs(broll_dir, exist_ok=True)
        asset1 = os.path.join(broll_dir, "escritorio_financeiro.mp4")
        asset2 = os.path.join(broll_dir, "grafico_lucro.mp4")
        Path(asset1).write_bytes(Path(self.video_path).read_bytes())
        Path(asset2).write_bytes(Path(self.video_path).read_bytes())

        segs = [
            {"startSec": 2.0, "endSec": 6.0, "text": "No escritório financeiro organizamos todo o fluxo da empresa."},
            {"startSec": 10.0, "endSec": 14.5, "text": "Esse gráfico de lucro mostra exatamente o crescimento."},
        ]
        plan = plan_and_fetch_broll(
            segs,
            interval_sec=6.0,
            local_library_dirs=[broll_dir],
            stock_provider="none",
        )
        self.assertEqual(plan["slotCount"], 2)
        self.assertEqual(plan["matchedCount"], 2)
        self.assertEqual(plan["slots"][0]["matchSource"], "local_library")
        self.assertEqual(Path(plan["slots"][0]["filePath"]).name, "escritorio_financeiro.mp4")
        self.assertEqual(Path(plan["slots"][1]["filePath"]).name, "grafico_lucro.mp4")
        self.assertEqual(plan["slots"][0]["sourceWidth"], 640)

        # Verify JSON-RPC dispatch wiring
        rpc_broll = dispatch_request(
            json.dumps({
                "jsonrpc": "2.0",
                "id": "b1",
                "method": "media.plan_and_fetch_broll",
                "params": {"segments": segs, "localLibraryDirs": [broll_dir], "stockProvider": "none"},
            })
        )
        self.assertTrue(rpc_broll["ok"])
        self.assertEqual(rpc_broll["data"]["matchedCount"], 2)

    def test_09_v3_custom_captions_sfx_colormatch_stringout_publish(self) -> None:
        # 1. Custom font & hex colors (#RRGGBB -> &H00BBGGRR in ASS)
        words = [
            {"word": "Capital", "startSec": 0.1, "endSec": 0.5},
            {"word": "líquido", "startSec": 0.55, "endSec": 1.0},
        ]
        cap = generate_animated_captions(
            words=words,
            style="hormozi_pop",
            font_name="Montserrat ExtraBold",
            font_size=82,
            primary_color_hex="#112233",
            highlight_color_hex="#FF5500",
            outline_color_hex="#000000",
            render_mov=False,
        )
        ass_text = Path(cap["assPath"]).read_text(encoding="utf-8")
        self.assertIn("Montserrat ExtraBold,82,&H00332211,&H000055FF", ass_text)
        self.assertIn(r"\c&H000055FF&", ass_text)

        # 2. AutoSFX synthesized WAV generation & disk caching
        sfx = resolve_sfx_asset("whoosh")
        self.assertTrue(os.path.exists(sfx["filePath"]))
        self.assertGreater(os.path.getsize(sfx["filePath"]), 1000)

        # 3. Auto-Color Match comparing video against itself -> near-zero deltas
        cm = compute_color_match(self.video_path, self.video_path)
        self.assertAlmostEqual(cm["recommendedLumetri"]["exposure"], 0.0, delta=0.05)
        self.assertAlmostEqual(cm["recommendedLumetri"]["saturation"], 100.0, delta=1.0)

        # 4. Stringout with out-of-order hookRange + excludeRanges
        segs = [
            {"startSec": 0.0, "endSec": 4.0, "text": "Introducao lenta para remover."},
            {"startSec": 4.5, "endSec": 9.0, "text": "Conteudo principal de fluxo."},
            {"startSec": 10.0, "endSec": 13.5, "text": "Frase matadora de gancho final!"},
        ]
        st = build_stringout_plan(
            segs,
            hook_range={"startSec": 10.0, "endSec": 13.5},
            exclude_ranges=[{"startSec": 0.0, "endSec": 4.0}],
        )
        self.assertGreaterEqual(st["selectedCount"], 2)
        self.assertEqual(st["keepRanges"][0], {"startSec": 10.0, "endSec": 13.5})
        self.assertTrue(all(r["startSec"] >= 4.0 for r in st["keepRanges"]))

        # 5. Publish package: thumbnails + contact sheet + chapters + ENTREGA markdown
        pkg = build_publish_package(
            self.video_path,
            segments=segs,
            title_hint="Gestao de Fluxo",
            target_chapters=3,
            thumbnail_count=2,
        )
        self.assertTrue(os.path.exists(pkg["reportPath"]))
        self.assertTrue(os.path.exists(pkg["contactSheetPath"]))
        self.assertEqual(len(pkg["thumbnails"]), 2)
        self.assertGreaterEqual(len(pkg["chapters"]), 2)
        self.assertEqual(pkg["chapters"][0]["timestamp"], "00:00")
        self.assertIn("00:00", pkg["youtubeChaptersText"])

    def test_10_style_dna_and_diff_learning(self) -> None:
        base_snapshot = {
            "sequenceName": "Reels_Editado",
            "durationSec": 18.0,
            "videoTracks": [
                {
                    "index": 0,
                    "clips": [
                        {
                            "index": 0, "name": "Hook", "startSec": 0.0, "endSec": 3.0,
                            "inPointSec": 45.0, "outPointSec": 48.0, "disabled": False,
                            "mediaPath": "C:/raw.mp4", "scaleValue": 100.0, "scaleTimeVarying": False,
                            "lumetri": {"contrast": 8.0, "saturation": 106.0},
                        },
                        {
                            "index": 1, "name": "Part1", "startSec": 3.0, "endSec": 9.0,
                            "inPointSec": 10.0, "outPointSec": 16.0, "disabled": False,
                            "mediaPath": "C:/raw.mp4", "scaleValue": 115.0, "scaleTimeVarying": False,
                            "lumetri": {"contrast": 10.0, "saturation": 106.0},
                        },
                        {
                            "index": 2, "name": "Part2", "startSec": 9.0, "endSec": 18.0,
                            "inPointSec": 17.5, "outPointSec": 26.5, "disabled": False,
                            "mediaPath": "C:/raw.mp4", "scaleValue": 100.0, "scaleTimeVarying": False,
                        },
                    ],
                },
                {
                    "index": 1,
                    "clips": [
                        {"index": 0, "name": "Broll1", "startSec": 4.0, "endSec": 7.0, "disabled": False}
                    ],
                },
            ],
            "audioTracks": [
                {"index": 0, "clips": [{"index": 0, "startSec": 0.0, "endSec": 18.0, "gainDb": 0.0}]},
                {"index": 1, "clips": [{"index": 0, "startSec": 0.0, "endSec": 18.0, "gainDb": -16.0, "levelTimeVarying": True}]},
                {"index": 2, "clips": [{"index": 0, "startSec": 3.0, "endSec": 3.3, "gainDb": -18.0}]},
            ],
        }
        words = [
            {"word": "ééé", "startSec": 8.0, "endSec": 8.5},
            {"word": "Capital", "startSec": 10.1, "endSec": 10.6},
            {"word": "giro", "startSec": 15.3, "endSec": 15.9},
        ]

        dna = extract_style_dna(base_snapshot, transcript_words=words)
        self.assertTrue(dna["pacing"]["pullsOpeningHook"])
        self.assertAlmostEqual(dna["pacing"]["minSilenceCutSec"], 1.5, places=2)
        self.assertAlmostEqual(dna["pacing"]["estimatedCutPaddingSec"], 0.1, places=2)
        self.assertEqual(dna["pacing"]["removedFillerRatio"], 1.0)
        self.assertEqual(dna["motion"]["preferredZoomPattern"], "alternating_cuts")
        self.assertAlmostEqual(dna["motion"]["avgZoomBoostPct"], 15.0, places=1)
        self.assertTrue(dna["broll"]["usesBroll"])
        self.assertEqual(dna["audio"]["sfxAvgGainDb"], -18.0)
        self.assertEqual(dna["color"]["lumetriAvg"]["saturation"], 106.0)

        # User revises AI output: cuts 60ms looser at end, lowers zoom 115->110, adds 1 B-Roll, lowers SFX -18->-22dB
        after_snapshot = json.loads(json.dumps(base_snapshot))
        after_snapshot["videoTracks"][0]["clips"][1]["outPointSec"] = 16.06
        after_snapshot["videoTracks"][0]["clips"][1]["scaleValue"] = 110.0
        after_snapshot["videoTracks"][1]["clips"].append({"index": 1, "name": "Broll2", "startSec": 11.0, "endSec": 14.0, "disabled": False})
        after_snapshot["audioTracks"][2]["clips"][0]["gainDb"] = -22.0

        diff = diff_style_snapshots(base_snapshot, after_snapshot, user_notes="Prefiro pausas dramaticas antes do CTA")
        self.assertAlmostEqual(diff["deltas"]["deltaZoomBoostPct"], -5.0, places=1)
        self.assertEqual(diff["deltas"]["brollCountDelta"], 1)
        self.assertAlmostEqual(diff["deltas"]["deltaSfxDb"], -4.0, places=1)
        self.assertGreaterEqual(len(diff["learnedRules"]), 4)

        p1 = merge_style_profile(None, dna, profile_meta={"id": "meu-estilo", "name": "Meu Estilo", "format": "reels"})
        p2 = merge_style_profile(p1, diff["afterDna"], diff_result=diff)
        self.assertEqual(p2["samplesAnalyzed"], 1)
        self.assertEqual(p2["diffSessionsLearned"], 1)
        self.assertGreater(p2["confidence"], p1["confidence"])
        self.assertLess(p2["motion"]["avgZoomBoostPct"], 15.0)
        self.assertAlmostEqual(p2["audio"]["sfxAvgGainDb"], -19.8, delta=0.5)

    def test_11_autorepeat_pro_multitake_cues_intrasegment(self) -> None:
        # 1. 4-take sequence with spoken retake cue ("Peraí, de novo.") + abandoned fragment + clean final take
        segs = [
            {"startSec": 0.0, "endSec": 2.2, "text": "Quando voce abre uma empresa precisa"},
            {"startSec": 2.8, "endSec": 3.6, "text": "Peraí, de novo."},
            {"startSec": 4.2, "endSec": 6.5, "text": "Quando você abre uma empresa precisa controlar"},
            {"startSec": 7.1, "endSec": 12.0, "text": "Quando você abre uma empresa precisa controlar o fluxo de caixa todos os dias."},
            {"startSec": 12.6, "endSec": 18.0, "text": "Agora vamos falar sobre margem liquida e reserva de emergencia."},
        ]
        res = detect_bad_takes(segs, padding_before_sec=0.08, padding_after_sec=0.10, duration_sec=18.5)
        self.assertEqual(res["badTakeCount"], 3)
        bad_indices = [b["segmentIndex"] for b in res["badTakes"]]
        self.assertEqual(bad_indices, [0, 1, 2])
        # All 3 bad attempts should merge into a clean cut ending right before seg 3 (7.1 - 0.08 = 7.02s)
        self.assertEqual(len(res["keepRanges"]), 1)
        self.assertAlmostEqual(res["keepRanges"][0]["startSec"], 7.02, places=2)
        self.assertAlmostEqual(res["keepRanges"][0]["endSec"], 18.5, places=2)
        self.assertGreater(res["removedSeconds"], 6.5)

        # 2. Intra-segment restart caught via word-level timestamps inside a single Whisper segment
        stutter_segs = [
            {"startSec": 0.0, "endSec": 5.5, "text": "O maior erro, o maior erro dos empresários é misturar contas."}
        ]
        stutter_words = [
            {"word": "O", "startSec": 0.1, "endSec": 0.2},
            {"word": "maior", "startSec": 0.25, "endSec": 0.55},
            {"word": "erro,", "startSec": 0.6, "endSec": 0.95},
            {"word": "o", "startSec": 1.35, "endSec": 1.45},
            {"word": "maior", "startSec": 1.5, "endSec": 1.85},
            {"word": "erro", "startSec": 1.9, "endSec": 2.2},
            {"word": "dos", "startSec": 2.25, "endSec": 2.45},
            {"word": "empresários", "startSec": 2.5, "endSec": 3.1},
            {"word": "é", "startSec": 3.15, "endSec": 3.25},
            {"word": "misturar", "startSec": 3.3, "endSec": 3.8},
            {"word": "contas.", "startSec": 3.85, "endSec": 4.4},
        ]
        res_intra = detect_bad_takes(stutter_segs, words=stutter_words, duration_sec=5.5)
        self.assertEqual(res_intra["badTakeCount"], 1)
        self.assertEqual(res_intra["badTakes"][0]["reason"], "intra_segment_restart")
        self.assertAlmostEqual(res_intra["keepRanges"][-1]["startSec"], 1.29, delta=0.1)


if __name__ == "__main__":
    unittest.main()

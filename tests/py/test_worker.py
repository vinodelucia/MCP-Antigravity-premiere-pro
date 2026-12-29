"""End-to-end unittest suite for Premiere Pro Studio v4.0 Python Media Worker & isolated src/apis."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKER_SRC = REPO_ROOT / "src" / "services" / "media-worker" / "src"
SRC_ROOT = REPO_ROOT / "src"
sys.path.insert(0, str(WORKER_SRC))
sys.path.insert(0, str(SRC_ROOT))

from apis.stock_media import fetch_stock_video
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
    vf = (
        "drawbox=x='if(lt(t,2.0),80+t*180,460)':y=90:w=90:h=120:color=white@1.0:t=fill,"
        "eq=brightness='if(lt(t,2.0),0.0,-0.15)'"
    )
    af = "volume='if(between(t,1.2,2.2),0.0001,0.5)':eval=frame"
    cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=0x101828:s=640x360:r=30:d=3.5",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=3.5",
        "-vf", vf, "-af", af,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        out_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to synthesize test video: {proc.stderr}")


def _create_tone_wav(out_path: str, expr: str) -> None:
    cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=16000:duration=4.5",
        "-af", expr,
        out_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to synthesize wav: {proc.stderr}")


class MediaWorkerV4Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        os.environ["PREMIERE_STUDIO_DATA_DIR"] = cls.tmp_dir.name
        cls.video_path = os.path.join(cls.tmp_dir.name, "sample_16x9.mp4")
        _create_synthetic_video(cls.video_path)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp_dir.cleanup()

    def test_01_probe_silences_loudness(self) -> None:
        info = probe_media(self.video_path)
        self.assertEqual(info["video"]["width"], 640)
        self.assertEqual(info["video"]["height"], 360)
        sil = detect_silences(self.video_path, threshold_db=-35.0, min_silence_sec=0.4)
        self.assertGreaterEqual(len(sil["keepRanges"]), 2)
        loud = analyze_loudness(self.video_path, target_lufs=-14.0)
        self.assertIn("integratedLufs", loud)

    def test_02_beats_and_podcast_speakers(self) -> None:
        beat_wav = os.path.join(self.tmp_dir.name, "beats.wav")
        _create_tone_wav(beat_wav, "volume='if(lt(mod(t,0.5),0.08),0.9,0.01)':eval=frame")
        self.assertGreaterEqual(detect_beats(beat_wav)["beatCount"], 3)

        spk1 = os.path.join(self.tmp_dir.name, "spk1.wav")
        spk2 = os.path.join(self.tmp_dir.name, "spk2.wav")
        _create_tone_wav(spk1, "volume='if(lt(t,2.2),0.8,0.01)':eval=frame")
        _create_tone_wav(spk2, "volume='if(gte(t,2.2),0.8,0.01)':eval=frame")
        pod = analyze_podcast_speakers([spk1, spk2], min_shot_sec=1.0)
        self.assertEqual(pod["segments"][0]["speakerIndex"], 0)
        self.assertEqual(pod["segments"][1]["speakerIndex"], 1)

    def test_03_smart_reframe_and_frames(self) -> None:
        reframe = smart_reframe_track(self.video_path, target_aspect="9:16", analysis_fps=8.0)
        self.assertEqual(reframe["targetWidth"], 1080)
        self.assertEqual(reframe["targetHeight"], 1920)
        self.assertTrue(reframe["boundsCheck"]["zeroBlackBarsGuaranteed"])
        self.assertIn("sceneCuts", detect_scenes(self.video_path, threshold=0.2))

        sheet = extract_frames(self.video_path, [0.5, 2.5], draw_safe_zones=True, contact_sheet=True)
        self.assertEqual(len(sheet["frames"]), 1)
        self.assertTrue(sheet["frames"][0]["isContactSheet"])

    def test_04_animated_captions_all_styles_and_alpha_mov(self) -> None:
        words = [
            {"word": "Esse", "startSec": 0.1, "endSec": 0.35},
            {"word": "segredo", "startSec": 0.36, "endSec": 0.75},
            {"word": "viral", "startSec": 0.76, "endSec": 1.15},
        ]
        for style in ["hormozi_pop", "karaoke_highlight", "box_bounce", "minimal_editorial", "cinema_fade"]:
            res = generate_animated_captions(
                words=words, style=style, width=720, height=1280, fps=30.0, render_mov=(style == "hormozi_pop")
            )
            self.assertTrue(os.path.exists(res["assPath"]))
            self.assertTrue(os.path.exists(res["srtPath"]))
            if style == "hormozi_pop":
                self.assertTrue(os.path.exists(res["movPath"]))
                mov_info = probe_media(res["movPath"])
                self.assertEqual(mov_info["video"]["codec"], "qtrle")
                self.assertEqual(mov_info["video"]["pixFmt"], "argb")
                # Regression test: verify rendered caption MOV actually has transparent (alpha==0) background
                chk = subprocess.run(
                    [
                        "ffmpeg", "-hide_banner", "-loglevel", "error",
                        "-ss", "0.2", "-i", res["movPath"],
                        "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-",
                    ],
                    capture_output=True,
                    check=True,
                )
                alphas = chk.stdout[3::4]
                alpha_zero_pct = 100.0 * alphas.count(0) / max(1, len(alphas))
                self.assertGreater(alpha_zero_pct, 80.0)

    def test_05_autorepeat_autoviral_jsonrpc(self) -> None:
        segs = [
            {"startSec": 0.0, "endSec": 2.0, "text": "Como editar videos muito mais rapido no"},
            {"startSec": 2.4, "endSec": 6.5, "text": "Como editar videos muito mais rapido no Premiere Pro!"},
            {"startSec": 6.8, "endSec": 25.5, "text": "O segredo nunca revelado de edicao rapida e usar atalhos e automacao inteligente para ganhar horas por semana com consistencia."},
        ]
        self.assertEqual(detect_bad_takes(segs)["badTakeCount"], 1)
        self.assertGreaterEqual(score_viral_candidates(segs, min_duration_sec=15.0, top_k=3)["candidateCount"], 1)
        rpc_res = dispatch_request(json.dumps({"jsonrpc": "2.0", "id": "t1", "method": "system.health", "params": {}}))
        self.assertTrue(rpc_res["ok"])

    def test_06_hardware_preprocess_fillers_sync_qc_fcpxml(self) -> None:
        hw = detect_hardware_profile()
        self.assertIn(hw["hardwareTier"], ("workstation", "mid-gpu", "cpu-laptop"))
        self.assertTrue(estimate_job_cost("viral_curation", duration_sec=1800, hardware_profile=hw)["requiresUserApproval"])
        self.assertFalse(estimate_job_cost("phrase_cut", duration_sec=60, hardware_profile=hw)["requiresUserApproval"])

        pre = preprocess_video(self.video_path, include_topic_sample=False)
        self.assertTrue(os.path.exists(pre["preprocessPath"]))
        self.assertTrue(preprocess_video(self.video_path, include_topic_sample=False)["fromCache"])

        words = [
            {"word": "Hoje", "startSec": 0.1, "endSec": 0.4},
            {"word": "ééé", "startSec": 0.5, "endSec": 0.9},
            {"word": "tipo", "startSec": 1.5, "endSec": 1.8},
        ]
        self.assertEqual(detect_filler_words(words, duration_sec=3.0)["fillerCount"], 2)

        ref_wav = os.path.join(self.tmp_dir.name, "cam_a.wav")
        delayed_wav = os.path.join(self.tmp_dir.name, "cam_b.wav")
        _create_tone_wav(ref_wav, "volume='if(between(t,1.00,1.40)+between(t,2.50,2.80),0.9,0.01)':eval=frame")
        _create_tone_wav(delayed_wav, "volume='if(between(t,1.75,2.15)+between(t,3.25,3.55),0.9,0.01)':eval=frame")
        sync = sync_multicam_audio([ref_wav, delayed_wav], max_offset_sec=5.0)
        self.assertAlmostEqual(abs(sync["tracks"][1]["offsetSec"]), 0.75, delta=0.05)

        self.assertIn("blackSegmentCount", detect_black_frames(self.video_path))
        xml_res = generate_premiere_xmeml(self.video_path, keep_ranges=[{"startSec": 0.0, "endSec": 1.2}], sequence_name="Test")
        self.assertEqual(ET.parse(xml_res["xmlPath"]).getroot().tag, "xmeml")

    def test_07_windowed_reframe_and_resilience(self) -> None:
        win = smart_reframe_track(self.video_path, target_aspect="9:16", start_sec=1.0, end_sec=2.5, analysis_fps=8.0)
        self.assertEqual(win["windowStartSec"], 1.0)
        self.assertLessEqual(win["durationSec"], 1.6)
        self.assertFalse(dispatch_request("{not valid json")["ok"])

    def test_08_split_screen_and_broll_local_matching(self) -> None:
        split = smart_reframe_track(self.video_path, target_aspect="9:16", layout="split_screen", analysis_fps=6.0)
        self.assertEqual(split["resolvedLayout"], "split_screen")
        self.assertTrue(split["splitScreen"]["zeroBlackBarsGuaranteed"])

        broll_dir = os.path.join(self.tmp_dir.name, "broll_lib")
        os.makedirs(broll_dir, exist_ok=True)
        Path(os.path.join(broll_dir, "escritorio_financeiro.mp4")).write_bytes(Path(self.video_path).read_bytes())
        segs = [{"startSec": 2.0, "endSec": 6.0, "text": "No escritório financeiro organizamos todo o fluxo."}]
        plan = plan_and_fetch_broll(segs, local_library_dirs=[broll_dir], stock_provider="none")
        self.assertEqual(plan["matchedCount"], 1)

    def test_09_custom_captions_sfx_colormatch_stringout_publish(self) -> None:
        words = [{"word": "Capital", "startSec": 0.1, "endSec": 0.5}]
        cap = generate_animated_captions(
            words=words, font_name="Montserrat", font_size=82, highlight_color_hex="#FF5500", render_mov=False
        )
        self.assertIn(r"\c&H000055FF&", Path(cap["assPath"]).read_text(encoding="utf-8"))
        self.assertTrue(os.path.exists(resolve_sfx_asset("whoosh")["filePath"]))
        self.assertAlmostEqual(compute_color_match(self.video_path, self.video_path)["recommendedLumetri"]["exposure"], 0.0, delta=0.05)

        segs = [
            {"startSec": 0.0, "endSec": 4.0, "text": "Introducao lenta."},
            {"startSec": 10.0, "endSec": 13.5, "text": "Frase matadora de gancho final!"},
        ]
        st = build_stringout_plan(segs, hook_range={"startSec": 10.0, "endSec": 13.5}, exclude_ranges=[{"startSec": 0.0, "endSec": 4.0}])
        self.assertEqual(st["keepRanges"][0], {"startSec": 10.0, "endSec": 13.5})

        pkg = build_publish_package(self.video_path, segments=segs, title_hint="Gestao", target_chapters=2, thumbnail_count=2)
        self.assertTrue(os.path.exists(pkg["reportPath"]))

    def test_10_style_dna_and_diff_learning(self) -> None:
        base_snapshot = {
            "sequenceName": "Reels_Editado",
            "durationSec": 18.0,
            "videoTracks": [
                {
                    "index": 0,
                    "clips": [
                        {"index": 0, "name": "Hook", "startSec": 0.0, "endSec": 3.0, "inPointSec": 45.0, "outPointSec": 48.0, "disabled": False, "scaleValue": 100.0},
                        {"index": 1, "name": "Part1", "startSec": 3.0, "endSec": 9.0, "inPointSec": 10.0, "outPointSec": 16.0, "disabled": False, "scaleValue": 115.0},
                    ],
                },
                {"index": 1, "clips": [{"index": 0, "name": "Broll1", "startSec": 4.0, "endSec": 7.0, "disabled": False}]},
            ],
            "audioTracks": [
                {"index": 0, "clips": [{"index": 0, "startSec": 0.0, "endSec": 18.0, "gainDb": 0.0}]},
                {"index": 2, "clips": [{"index": 0, "startSec": 3.0, "endSec": 3.3, "gainDb": -18.0}]},
            ],
        }
        dna = extract_style_dna(base_snapshot)
        after = json.loads(json.dumps(base_snapshot))
        after["videoTracks"][0]["clips"][1]["scaleValue"] = 110.0
        after["audioTracks"][1]["clips"][0]["gainDb"] = -22.0
        diff = diff_style_snapshots(base_snapshot, after)
        p1 = merge_style_profile(None, dna, profile_meta={"id": "meu-estilo", "name": "Meu Estilo", "format": "reels"})
        p2 = merge_style_profile(p1, diff["afterDna"], diff_result=diff)
        self.assertGreater(p2["confidence"], p1["confidence"])

    def test_11_autorepeat_pro_multitake_and_intrasegment(self) -> None:
        segs = [
            {"startSec": 0.0, "endSec": 2.2, "text": "Quando voce abre uma empresa precisa"},
            {"startSec": 2.8, "endSec": 3.6, "text": "Peraí, de novo."},
            {"startSec": 4.2, "endSec": 6.5, "text": "Quando você abre uma empresa precisa controlar"},
            {"startSec": 7.1, "endSec": 12.0, "text": "Quando você abre uma empresa precisa controlar o fluxo de caixa todos os dias."},
        ]
        res = detect_bad_takes(segs, padding_before_sec=0.08, padding_after_sec=0.10, duration_sec=12.5)
        self.assertEqual(res["badTakeCount"], 3)
        self.assertAlmostEqual(res["keepRanges"][0]["startSec"], 7.02, places=2)

    def test_12_isolated_apis_stock_media_offline(self) -> None:
        cache_dir = Path(self.tmp_dir.name) / "stock_cache"
        fp, prov, note = fetch_stock_video("office", "landscape", "none", cache_dir)
        self.assertIsNone(fp)
        self.assertIsNone(prov)
        self.assertIsNone(note)

        fp2, prov2, note2 = fetch_stock_video("office", "landscape", "auto", cache_dir, pexels_api_key=None, pixabay_api_key=None)
        self.assertIsNone(fp2)
        self.assertIsNone(prov2)
        self.assertIn("PEXELS_API_KEY", note2 or "")


if __name__ == "__main__":
    unittest.main()

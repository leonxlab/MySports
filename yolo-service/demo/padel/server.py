"""Web demo padel: unggah klip (atau pakai klip sintetis), tandai 4 sudut lapangan, lihat hasil deteksi.

Jalankan dari folder yolo-service:
    python -m demo.padel.server            # http://127.0.0.1:8010
    python -m demo.padel.server --port 9000

Memakai PadelDetector yang sama dengan worker (tanpa salinan logika). Hanya untuk demo lokal.
"""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.detector import SegmentContext
from app.core.device import resolve_device
from app.modules.calibration.points import CourtMapper
from app.modules.padel.bounce import classify_landing, find_bounce_candidates, is_floor_bounce
from app.modules.padel.detector import CUSTOM_WEIGHTS, FALLBACK_WEIGHTS, PadelDetector
from demo.common import DemoSport, create_demo_app, run, segment_id_for

_detector: PadelDetector | None = None


def detector() -> PadelDetector:
    global _detector
    if _detector is None:
        d = PadelDetector(resolve_device(), settings.models_dir)
        d.load()
        _detector = d
    return _detector


def make_sample() -> tuple[Path, Path]:
    from scripts import make_synthetic_padel

    src = make_synthetic_padel.OUT / "padel_synthetic.mp4"
    cal = make_synthetic_padel.OUT / "padel_synthetic.calibration.json"
    if not src.exists() or not cal.exists():
        make_synthetic_padel.main()
    return src, cal


def analyze(path: Path, mapper: CourtMapper, calibration: dict, video_id: str) -> dict:
    ctx = SegmentContext(
        segment_id=segment_id_for(video_id),
        session_id=uuid.uuid4(),
        match_id=None,
        camera="home",
        sport="padel",
        calibration=calibration,
    )
    start = time.perf_counter()
    det = detector()
    track, frame_size = det.track_ball(path, 0)
    events = det.events_from_track(track, frame_size, mapper, ctx)

    # Semua kandidat, termasuk yang ditolak sebagai pantulan dinding, supaya terlihat di peta.
    geo = mapper.geometry
    bounces = []
    for cand in find_bounce_candidates(track):
        landing = classify_landing(cand, mapper, frame_size)
        bounces.append(
            {
                "t_ms": landing.t_ms,
                "x": cand.point.x,
                "y": cand.point.y,
                "court_x": landing.court_xy[0],
                "court_y": landing.court_xy[1],
                "floor": is_floor_bounce(cand, landing.court_xy, (geo.width_m, geo.length_m)),
                "in_bounds": landing.in_bounds,
                "side": landing.side,
                "confidence": landing.confidence,
            }
        )
    return {
        "frame": {"width": frame_size[0], "height": frame_size[1]},
        "track": [{"t_ms": p.t_ms, "x": p.x, "y": p.y, "c": p.confidence} for p in track],
        "bounces": bounces,
        "events": [json.loads(e.model_dump_json()) for e in events],
        "elapsed_s": round(time.perf_counter() - start, 2),
    }


def tracker_info() -> str:
    custom = settings.models_dir / CUSTOM_WEIGHTS
    return f"YOLO {CUSTOM_WEIGHTS if custom.exists() else FALLBACK_WEIGHTS}"


app = create_demo_app(
    DemoSport(
        sport="padel",
        title="Demo Padel",
        static_dir=Path(__file__).parent / "static",
        layouts=("standard",),
        make_sample=make_sample,
        analyze=analyze,
        tracker_info=tracker_info,
    )
)


if __name__ == "__main__":
    run(app, "Demo padel", 8010)

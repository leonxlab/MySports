"""Web demo bulu tangkis: unggah klip (atau pakai klip sintetis), tandai 4 sudut lapangan, lihat hasil.

Jalankan dari folder yolo-service:
    python -m demo.badminton.server            # http://127.0.0.1:8011
    python -m demo.badminton.server --port 9001

Memakai BadmintonDetector yang sama dengan worker (tanpa salinan logika). Hanya untuk demo lokal.
"""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.detector import SegmentContext
from app.core.device import resolve_device
from app.modules.badminton.detector import CUSTOM_WEIGHTS, BadmintonDetector
from app.modules.badminton.landing import classify_landing, find_landings
from app.modules.calibration.points import CourtMapper
from demo.common import DemoSport, create_demo_app, run, segment_id_for

_detector: BadmintonDetector | None = None


def detector() -> BadmintonDetector:
    global _detector
    if _detector is None:
        d = BadmintonDetector(resolve_device(), settings.models_dir)
        d.load()
        _detector = d
    return _detector


def make_sample() -> tuple[Path, Path]:
    from scripts import make_synthetic_badminton

    src = make_synthetic_badminton.OUT / "badminton_synthetic.mp4"
    cal = make_synthetic_badminton.OUT / "badminton_synthetic.calibration.json"
    if not src.exists() or not cal.exists():
        make_synthetic_badminton.main()
    return src, cal


def analyze(path: Path, mapper: CourtMapper, calibration: dict, video_id: str) -> dict:
    ctx = SegmentContext(
        segment_id=segment_id_for(video_id),
        session_id=uuid.uuid4(),
        match_id=None,
        camera="home",
        sport="badminton",
        calibration=calibration,
    )
    start = time.perf_counter()
    det = detector()
    track, frame_size = det.track_shuttle(path, 0)
    events = det.events_from_track(track, frame_size, mapper, ctx)

    landings = []
    for cand in find_landings(track):
        landing = classify_landing(cand, mapper, frame_size)
        landings.append(
            {
                "t_ms": landing.t_ms,
                "x": cand.point.x,
                "y": cand.point.y,
                "court_x": landing.court_xy[0],
                "court_y": landing.court_xy[1],
                "in_bounds": landing.in_bounds,
                "side": landing.side,
                "confidence": landing.confidence,
            }
        )
    return {
        "frame": {"width": frame_size[0], "height": frame_size[1]},
        "track": [{"t_ms": p.t_ms, "x": p.x, "y": p.y, "c": p.confidence} for p in track],
        "landings": landings,
        "events": [json.loads(e.model_dump_json()) for e in events],
        "tracker": det.tracker_name,
        "elapsed_s": round(time.perf_counter() - start, 2),
    }


def tracker_info() -> str:
    custom = settings.models_dir / CUSTOM_WEIGHTS
    return f"YOLO {CUSTOM_WEIGHTS}" if custom.exists() else "pelacak gerak (tanpa model)"


app = create_demo_app(
    DemoSport(
        sport="badminton",
        title="Demo Bulu Tangkis",
        static_dir=Path(__file__).parent / "static",
        layouts=("doubles", "singles"),
        make_sample=make_sample,
        analyze=analyze,
        tracker_info=tracker_info,
    )
)


if __name__ == "__main__":
    run(app, "Demo bulu tangkis", 8011)

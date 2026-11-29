"""Test deteksi kok mendarat dengan lintasan sintetis (tanpa GPU, tanpa video, tanpa torch)."""

from pathlib import Path
from uuid import uuid4

import numpy as np
import pytest

from app.core.detector import SegmentContext
from app.modules.badminton.detector import BadmintonDetector
from app.modules.badminton.landing import TrackPoint, classify_landing, find_landings
from app.modules.calibration.points import (
    CourtMapper,
    apply_homography,
    court_geometry,
    parse_calibration,
)

# Perspektif sintetis lapangan -> piksel (gaya sama dengan test_calibration_points).
H_TRUE = np.array([[110.0, 15.0, 600.0], [3.0, -45.0, 1000.0], [0.0, 0.02, 1.0]])
FRAME = (1920, 1080)


def to_pixel(x: float, y: float) -> tuple[float, float]:
    return apply_homography(H_TRUE, x, y)


def make_mapper(layout: str = "doubles") -> CourtMapper:
    geo = court_geometry("badminton", layout)
    corners = [dict(zip(("x", "y"), to_pixel(x, y), strict=True)) for x, y in geo.corners_m]
    cal = parse_calibration(
        {
            "version": 1,
            "sport": "badminton",
            "layout": layout,
            "cameras": {
                "home": {
                    "frame": {"width": FRAME[0], "height": FRAME[1]},
                    "court_corners": corners,
                    "targets": [],
                    "marked_at": "2026-11-27T00:00:00Z",
                }
            },
        }
    )
    return CourtMapper.from_calibration(cal, "home")


def landing_track(court_x: float, court_y: float, start_ms: int = 1000, rest_frames: int = 15):
    """Kok terbang 10 frame menuju titik lantai, lalu diam `rest_frames` frame (30 fps)."""
    px, py = to_pixel(court_x, court_y)
    flight = [
        TrackPoint(start_ms + i * 33, px - (10 - i) * 12, py - (10 - i) * 18, 0.8)
        for i in range(10)
    ]
    rest = [TrackPoint(start_ms + (10 + i) * 33, px, py, 0.9) for i in range(rest_frames)]
    return flight + rest


def test_kok_yang_terbang_lalu_diam_terdeteksi_sekali():
    landings = find_landings(landing_track(3.0, 4.0))

    assert len(landings) == 1
    assert landings[0].point.t_ms == 1000 + 10 * 33


def test_kok_yang_hanya_terbang_bukan_pendaratan():
    px, py = to_pixel(3.0, 4.0)
    flying = [TrackPoint(i * 33, px + i * 10, py - i * 8) for i in range(20)]

    assert find_landings(flying) == []


def test_berhenti_terlalu_singkat_bukan_pendaratan():
    # Kok ditangkap raket sesaat (kurang dari 300 ms) lalu dipukul lagi.
    assert find_landings(landing_track(3.0, 4.0, rest_frames=5)) == []


def test_kok_diam_sejak_awal_bukan_pendaratan():
    px, py = to_pixel(3.0, 4.0)
    resting = [TrackPoint(i * 33, px, py) for i in range(30)]

    assert find_landings(resting) == []


def test_getaran_deteksi_saat_diam_tetap_dianggap_diam():
    track = landing_track(3.0, 4.0)
    jittered = [
        TrackPoint(p.t_ms, p.x + (1.5 if i % 2 else -1.5), p.y, p.confidence) if i >= 10 else p
        for i, p in enumerate(track)
    ]

    assert len(find_landings(jittered)) == 1


def test_dua_rally_terpisah_menghasilkan_dua_pendaratan():
    first = landing_track(3.0, 4.0, start_ms=1000)
    second = landing_track(2.0, 10.0, start_ms=3000)

    assert [c.point.t_ms for c in find_landings(first + second)] == [1330, 3330]


def test_mendarat_di_dalam_sisi_home():
    cand = find_landings(landing_track(3.0, 4.0))[0]
    landing = classify_landing(cand, make_mapper(), FRAME)

    assert landing.in_bounds is True
    assert landing.side == "home"
    assert landing.confidence == pytest.approx(0.8)


def test_mendarat_lewat_garis_belakang_jauh_keluar_sisi_away():
    cand = find_landings(landing_track(3.0, 13.9))[0]
    landing = classify_landing(cand, make_mapper(), FRAME)

    assert landing.in_bounds is False
    assert landing.side == "away"


def test_menyentuh_garis_dihitung_masuk():
    cand = find_landings(landing_track(6.12, 5.0))[0]  # 2 cm di luar garis samping, dalam toleransi

    assert classify_landing(cand, make_mapper(), FRAME).in_bounds is True


def test_layout_tunggal_memakai_lebar_tunggal():
    # Kalibrasi tunggal: sudut lapangan tunggal (5.18 m). Titik 5.5 m keluar di tunggal.
    mapper = make_mapper("singles")
    cand = find_landings(landing_track(5.5, 5.0))[0]

    assert classify_landing(cand, mapper, FRAME).in_bounds is False


def make_ctx() -> SegmentContext:
    return SegmentContext(
        segment_id=uuid4(), session_id=uuid4(), match_id=None, camera="home", sport="badminton"
    )


def test_events_from_track_menghasilkan_ball_landed_dan_id_deterministik():
    detector = BadmintonDetector("cpu", Path("."))
    ctx = make_ctx()
    track = landing_track(3.0, 4.0, start_ms=1000) + landing_track(3.0, 13.9, start_ms=3000)

    events = detector.events_from_track(track, FRAME, make_mapper(), ctx)
    again = detector.events_from_track(track, FRAME, make_mapper(), ctx)

    assert [e.type for e in events] == ["ball_landed", "ball_landed"]
    assert [e.sport for e in events] == ["badminton", "badminton"]
    assert [(e.payload.in_bounds, e.payload.side) for e in events] == [
        (True, "home"),
        (False, "away"),
    ]
    assert [e.event_id for e in events] == [e.event_id for e in again]


def test_process_tanpa_kalibrasi_tidak_menghasilkan_event():
    assert BadmintonDetector("cpu", Path(".")).process(Path("x.mp4"), make_ctx()) == []

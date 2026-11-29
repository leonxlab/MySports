"""Test analisis lintasan bola padel dengan lintasan sintetis (tanpa GPU, tanpa video, tanpa torch)."""

from pathlib import Path
from uuid import uuid4

import numpy as np
import pytest

from app.core.detector import SegmentContext
from app.modules.calibration.points import (
    CourtMapper,
    apply_homography,
    court_geometry,
    parse_calibration,
)
from app.modules.padel import bounce
from app.modules.padel.bounce import TrackPoint, classify_landing, find_bounce_candidates
from app.modules.padel.detector import PadelDetector

# Perspektif sintetis lapangan -> piksel (sama gaya dengan test_calibration_points).
H_TRUE = np.array([[60.0, 8.0, 400.0], [2.0, -20.0, 1000.0], [0.0, 0.012, 1.0]])
FRAME = (1920, 1080)


def to_pixel(x: float, y: float) -> tuple[float, float]:
    return apply_homography(H_TRUE, x, y)


def make_mapper() -> CourtMapper:
    geo = court_geometry("padel", "standard")
    corners = [dict(zip(("x", "y"), to_pixel(x, y), strict=True)) for x, y in geo.corners_m]
    cal = parse_calibration(
        {
            "version": 1,
            "sport": "padel",
            "layout": "standard",
            "cameras": {
                "home": {
                    "frame": {"width": FRAME[0], "height": FRAME[1]},
                    "court_corners": corners,
                    "targets": [],
                    "marked_at": "2026-11-12T08:00:00Z",
                }
            },
        }
    )
    return CourtMapper.from_calibration(cal, "home")


def bouncing_track(court_x: float, court_y: float, start_ms: int = 1000) -> list[TrackPoint]:
    """Bola jatuh ke titik lapangan lalu naik lagi: y piksel naik ke maksimum lalu turun, 30 fps."""
    px, py = to_pixel(court_x, court_y)
    offsets = [-30, -20, -10, 0, -10, -20, -30]  # jarak piksel di atas titik sentuh
    return [
        TrackPoint(t_ms=start_ms + i * 33, x=px, y=py + dy, confidence=0.9)
        for i, dy in enumerate(offsets)
    ]


def test_satu_pantulan_terdeteksi_sekali():
    candidates = find_bounce_candidates(bouncing_track(5.0, 10.0))

    assert len(candidates) == 1
    assert candidates[0].point.t_ms == 1000 + 3 * 33


def test_bola_yang_hanya_turun_tidak_dianggap_pantulan():
    px, py = to_pixel(5.0, 10.0)
    falling = [TrackPoint(i * 33, px, py + i * 10) for i in range(10)]

    assert find_bounce_candidates(falling) == []


def test_getaran_kecil_disaring_oleh_min_drop():
    px, py = to_pixel(5.0, 10.0)
    jitter = [TrackPoint(i * 33, px, py + (1.0 if i % 2 else 0.0)) for i in range(12)]

    assert find_bounce_candidates(jitter) == []


def test_dua_pantulan_berdekatan_dihitung_satu():
    first = bouncing_track(5.0, 10.0, start_ms=1000)
    second = bouncing_track(5.0, 10.0, start_ms=1000 + 6 * 33)  # < min_gap_ms

    assert len(find_bounce_candidates(first + second)) == 1


def test_pantulan_di_dalam_lapangan_masuk_dan_sisi_home():
    cand = find_bounce_candidates(bouncing_track(5.0, 4.0))[0]
    landing = classify_landing(cand, make_mapper(), FRAME)

    assert landing.in_bounds is True
    assert landing.side == "home"
    assert landing.confidence == pytest.approx(0.9)


def test_pantulan_di_luar_garis_belakang_keluar_dan_sisi_away():
    cand = find_bounce_candidates(bouncing_track(5.0, 21.0))[0]
    landing = classify_landing(cand, make_mapper(), FRAME)

    assert landing.in_bounds is False
    assert landing.side == "away"


def make_ctx() -> SegmentContext:
    return SegmentContext(
        segment_id=uuid4(), session_id=uuid4(), match_id=None, camera="home", sport="padel"
    )


def test_events_from_track_menghasilkan_ball_landed_dan_id_deterministik(monkeypatch):
    monkeypatch.setattr("app.modules.padel.detector.is_floor_bounce", lambda *_: True)
    detector = PadelDetector("cpu", Path("."))
    ctx = make_ctx()
    track = bouncing_track(5.0, 4.0) + bouncing_track(5.0, 21.0, start_ms=3000)

    events = detector.events_from_track(track, FRAME, make_mapper(), ctx)
    again = detector.events_from_track(track, FRAME, make_mapper(), ctx)

    assert [e.type for e in events] == ["ball_landed", "ball_landed"]
    assert [e.payload.in_bounds for e in events] == [True, False]
    assert [e.event_id for e in events] == [e.event_id for e in again]
    assert len({e.event_id for e in events}) == 2


def test_pantulan_dinding_tidak_menjadi_event(monkeypatch):
    monkeypatch.setattr("app.modules.padel.detector.is_floor_bounce", lambda *_: False)
    detector = PadelDetector("cpu", Path("."))

    assert (
        detector.events_from_track(bouncing_track(5.0, 4.0), FRAME, make_mapper(), make_ctx()) == []
    )


def test_process_tanpa_kalibrasi_tidak_menghasilkan_event():
    detector = PadelDetector("cpu", Path("."))

    assert detector.process(Path("tidak-dipakai.mp4"), make_ctx()) == []


# Spesifikasi is_floor_bounce.
def test_spesifikasi_is_floor_bounce_lantai_di_tengah_lapangan():
    cand = find_bounce_candidates(bouncing_track(5.0, 8.0))[0]

    assert bounce.is_floor_bounce(cand, (5.0, 8.0), (10.0, 20.0)) is True


def test_spesifikasi_is_floor_bounce_dinding_samping_bukan_lantai():
    track = bouncing_track(0.02, 8.0)
    px = track[0].x
    # Bola menghantam dinding kiri: arah x piksel berbalik di titik pantulan.
    track = [
        TrackPoint(p.t_ms, px + abs(i - 3) * 15, p.y, p.confidence) for i, p in enumerate(track)
    ]
    cand = find_bounce_candidates(track)[0]

    assert bounce.is_floor_bounce(cand, (0.02, 8.0), (10.0, 20.0)) is False


def test_pantulan_saat_bola_mendekati_kamera_tetap_terdeteksi():
    # Sesudah pantul, bola naik tapi juga mendekat: y piksel nyaris datar, bukan naik lagi.
    px, py = to_pixel(5.0, 6.0)
    ys = [py - 60, py - 40, py - 20, py, py + 1, py + 2, py + 2]
    track = [TrackPoint(1000 + i * 33, px, y) for i, y in enumerate(ys)]

    candidates = find_bounce_candidates(track)

    assert [c.point.t_ms for c in candidates] == [1000 + 3 * 33]


def test_jendela_yang_melompati_deteksi_hilang_ditolak():
    track = bouncing_track(5.0, 10.0)
    gap = [*track[:3], *(TrackPoint(p.t_ms + 500, p.x, p.y) for p in track[3:])]

    assert find_bounce_candidates(gap) == []


def test_pantulan_saat_bola_menjauhi_kamera_tetap_terdeteksi():
    # Sebelum pantul y piksel nyaris datar (menjauh menutupi jatuh), sesudahnya naik tajam.
    px, py = to_pixel(5.0, 16.0)
    ys = [py - 2, py - 1, py - 1, py, py - 12, py - 22, py - 32]
    track = [TrackPoint(1000 + i * 33, px, y) for i, y in enumerate(ys)]

    assert [c.point.t_ms for c in find_bounce_candidates(track)] == [1000 + 3 * 33]


def test_terbang_bebas_tanpa_kontak_bukan_pantulan():
    # Parabola gravitasi: kecepatan berubah pelan ke bawah, tidak pernah melonjak ke atas.
    px, py = to_pixel(5.0, 10.0)
    track = [TrackPoint(i * 33, px, py - 200 + 0.5 * 0.003 * (i * 33) ** 2 / 10) for i in range(30)]

    assert find_bounce_candidates(track) == []

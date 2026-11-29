"""Deteksi kok mendarat dari lintasan. Murni Python: tanpa torch, ultralytics, atau OpenCV.

Berbeda dengan bola padel, kok tidak memantul: kok jatuh lalu diam di lantai, dan satu kali jatuh
selalu mengakhiri rally. Jadi tanda mendarat = transisi BERGERAK -> DIAM, bukan perubahan arah.
Ini tidak terpengaruh perspektif: kok yang menjauh atau mendekat kamera sama-sama berhenti total.

Alur: `find_landings` (bergerak lalu diam) -> `classify_landing` (dalam atau luar, sisi mana).
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.calibration.points import CourtMapper


@dataclass(frozen=True)
class TrackPoint:
    t_ms: int
    x: float  # piksel, resolusi segmen
    y: float  # piksel, resolusi segmen
    confidence: float = 1.0


@dataclass(frozen=True)
class LandingCandidate:
    index: int  # posisi di lintasan: titik diam pertama
    point: TrackPoint
    before: tuple[TrackPoint, ...]  # titik bergerak sebelum mendarat
    after: tuple[TrackPoint, ...]  # titik diam sesudah mendarat


@dataclass(frozen=True)
class Landing:
    t_ms: int
    in_bounds: bool
    side: str  # "home" | "away"
    confidence: float
    court_xy: tuple[float, float]


def _speed(a: TrackPoint, b: TrackPoint) -> float:
    """Kecepatan piksel per ms antara dua titik."""
    return math.hypot(b.x - a.x, b.y - a.y) / max(b.t_ms - a.t_ms, 1)


def find_landings(
    track: Sequence[TrackPoint],
    window: int = 3,
    min_move_speed: float = 0.12,
    still_radius_px: float = 4.0,
    min_still_ms: int = 300,
    max_frame_gap_ms: int = 150,
) -> list[LandingCandidate]:
    """Titik di mana kok berhenti setelah terbang.

    Syarat: `window` titik sebelumnya bergerak rata-rata >= `min_move_speed` piksel/ms
    (30 fps: 0.12 = 3.6 piksel per frame), lalu semua titik selama >= `min_still_ms` sesudahnya
    berada dalam `still_radius_px` dari titik mendarat. Sesudah satu pendaratan, kandidat berikutnya
    baru dicari setelah kok bergerak lagi (diambil pemain untuk servis berikutnya).
    `max_frame_gap_ms` menolak jendela yang melompati deteksi hilang terlalu lama.
    """
    out: list[LandingCandidate] = []
    i = window
    while i < len(track):
        pt = track[i]
        before = track[i - window : i]
        moving_span = [*before, pt]
        if any(
            b.t_ms - a.t_ms > max_frame_gap_ms
            for a, b in zip(moving_span, moving_span[1:], strict=False)
        ):
            i += 1
            continue
        if _speed(before[0], pt) < min_move_speed:
            i += 1
            continue

        after: list[TrackPoint] = []
        j = i + 1
        while j < len(track):
            q = track[j]
            prev = track[j - 1]
            if q.t_ms - prev.t_ms > max_frame_gap_ms:
                break
            if math.hypot(q.x - pt.x, q.y - pt.y) > still_radius_px:
                break
            after.append(q)
            j += 1
        if not after or after[-1].t_ms - pt.t_ms < min_still_ms:
            i += 1
            continue

        out.append(LandingCandidate(i, pt, tuple(before), tuple(after)))
        i = j  # lompat ke titik pertama yang bergerak lagi
    return out


def classify_landing(
    candidate: LandingCandidate,
    mapper: CourtMapper,
    frame_size: tuple[int, int],
) -> Landing:
    """Petakan titik mendarat ke lapangan: dalam atau luar (menyentuh garis = masuk) dan sisi.

    Batas lapangan mengikuti layout kalibrasi: Coach menandai sudut lapangan tunggal untuk
    `singles` dan sudut luar ganda untuk `doubles`.
    TODO(decision): `side` memakai separuh lapangan, y < L/2 = "home" (dekat kamera acuan).
    """
    cx, cy = mapper.to_court(candidate.point.x, candidate.point.y, frame_size)
    return Landing(
        t_ms=candidate.point.t_ms,
        in_bounds=mapper.is_inside(candidate.point.x, candidate.point.y, frame_size),
        side="home" if cy < mapper.geometry.length_m / 2 else "away",
        confidence=min(p.confidence for p in (*candidate.before, candidate.point)),
        court_xy=(cx, cy),
    )

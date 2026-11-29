"""Analisis lintasan bola padel. Murni numpy: tanpa torch, ultralytics, atau OpenCV.

Detektor YOLO hanya menghasilkan titik bola per frame (`TrackPoint`). Semua keputusan "apakah ini
bola mendarat, dan di dalam atau di luar" ada di sini, supaya bisa diuji dengan lintasan sintetis
tanpa video dan tanpa GPU.

Alur: `find_bounce_candidates` (titik balik vertikal) -> `is_floor_bounce` (lantai atau dinding)
-> `classify_landing` (dalam atau luar, sisi mana).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.calibration.points import CourtMapper

NEAR_WALL_M = 0.5  # pantulan sejauh ini dari tepi lapangan bisa jadi dinding kaca
MIN_DX_PX = 4.0  # perubahan x piksel minimal agar dianggap berbalik arah, bukan getaran


@dataclass(frozen=True)
class TrackPoint:
    t_ms: int
    x: float  # piksel, resolusi segmen
    y: float  # piksel, resolusi segmen (naik ke bawah, seperti OpenCV)
    confidence: float = 1.0


@dataclass(frozen=True)
class BounceCandidate:
    index: int  # posisi di lintasan
    point: TrackPoint
    before: tuple[TrackPoint, ...]
    after: tuple[TrackPoint, ...]


@dataclass(frozen=True)
class Landing:
    t_ms: int
    in_bounds: bool
    side: str  # "home" | "away"
    confidence: float
    court_xy: tuple[float, float]


def find_bounce_candidates(
    track: Sequence[TrackPoint],
    window: int = 3,
    min_kink: float = 0.15,
    min_gap_ms: int = 300,
    max_frame_gap_ms: int = 150,
) -> list[BounceCandidate]:
    """Titik kontak: kecepatan vertikal bola di layar tiba-tiba berubah ke arah atas.

    Selama terbang bebas, gravitasi hanya mengubah kecepatan pelan-pelan ke arah bawah. Lonjakan
    ke atas (`v_sebelum - v_sesudah >= min_kink`, piksel per ms) hanya terjadi karena kontak.
    Ini lebih umum dari maksimum lokal y piksel, karena perspektif kamera:
      - bola mendekati kamera: jatuh tajam di layar, lalu datar (gerak mendekat menutupi naiknya)
      - bola menjauhi kamera: datar di layar, lalu naik tajam (gerak menjauh menutupi jatuhnya)

    Titik berurutan yang lolos dikelompokkan, diambil perubahan terbesar per kelompok. Kelompok
    yang muncul < `min_gap_ms` sesudah kelompok sebelumnya dibuang: kontak sesudah pantulan lantai
    secepat itu adalah pukulan raket, bukan pantulan lain. Pukulan raket yang tidak didahului
    pantulan tetap lolos di sini. `max_frame_gap_ms` menolak jendela yang melompati deteksi hilang.
    Pantulan dinding dan lantai sama-sama lolos di sini, pemisahnya `is_floor_bounce`.
    """
    runs: list[list[tuple[float, BounceCandidate]]] = []
    for i in range(window, len(track) - window):
        pt = track[i]
        span = track[i - window : i + 1 + window]
        if any(b.t_ms - a.t_ms > max_frame_gap_ms for a, b in zip(span, span[1:], strict=False)):
            continue
        before, after = span[:window], span[window + 1 :]
        v_before = (pt.y - before[0].y) / max(pt.t_ms - before[0].t_ms, 1)
        v_after = (after[-1].y - pt.y) / max(after[-1].t_ms - pt.t_ms, 1)
        kink = v_before - v_after
        if kink < min_kink:
            continue
        cand = BounceCandidate(i, pt, tuple(before), tuple(after))
        if runs and runs[-1][-1][1].index == i - 1:
            runs[-1].append((kink, cand))
        else:
            runs.append([(kink, cand)])

    out: list[BounceCandidate] = []
    for run in runs:
        best = max(run, key=lambda kc: kc[0])[1]
        if out and run[0][1].point.t_ms - out[-1].point.t_ms < min_gap_ms:
            continue
        out.append(best)
    return out


def is_floor_bounce(
    candidate: BounceCandidate,
    court_xy: tuple[float, float],
    court_size_m: tuple[float, float],
) -> bool:
    """True bila pantulan ini terjadi di LANTAI. False bila di dinding kaca atau jaring.

    Padel dikelilingi dinding kaca, jadi bola yang menghantam dinding juga "turun lalu naik" atau
    berbalik arah di layar. Kalau semuanya dihitung, setiap pantulan dinding menjadi event palsu.

    Yang tersedia untuk memutuskan:
      - `candidate.before` / `candidate.after`: titik lintasan sebelum dan sesudah pantulan (piksel).
        Lantai biasanya mempertahankan arah horizontal (x), dinding membaliknya.
      - `court_xy`: posisi pantulan di lapangan, meter. x melintang 0..W, y memanjang 0..L.
      - `court_size_m`: (W, L), padel standar (10, 20). Dinding ada di x~0, x~W, y~0, y~L.

    Trade-off yang perlu dipilih:
      - Mengandalkan jarak ke dinding: sederhana, tapi bola yang mendarat dekat garis belakang
        (sering terjadi di padel) bisa salah dianggap pantulan dinding.
      - Mengandalkan pembalikan arah horizontal: lebih akurat untuk dinding, tapi rapuh kalau
        deteksi bola bergetar atau kamera dari sisi (arah x piksel jadi tidak berarti).
      - Gabungan keduanya (dinding hanya bila dekat tepi DAN arah x berbalik) paling aman,
        dengan harga kode lebih panjang.

    Dipilih gabungan: dinding hanya bila dekat tepi DAN arah x piksel berbalik. Bola yang mendarat
    dekat garis belakang tanpa berbalik arah tetap dihitung lantai.
    TODO(decision): NEAR_WALL_M dan MIN_DX_PX diambil dari uji klip nyata, bukan ditetapkan di sini.
    """
    width, length = court_size_m
    x, y = court_xy
    near_wall = (
        x < NEAR_WALL_M or x > width - NEAR_WALL_M or y < NEAR_WALL_M or y > length - NEAR_WALL_M
    )
    if not near_wall:
        return True
    dx_before = candidate.point.x - candidate.before[0].x
    dx_after = candidate.after[-1].x - candidate.point.x
    reversed_x = dx_before * dx_after < 0 and min(abs(dx_before), abs(dx_after)) >= MIN_DX_PX
    return not reversed_x


def classify_landing(
    candidate: BounceCandidate,
    mapper: CourtMapper,
    frame_size: tuple[int, int],
) -> Landing:
    """Petakan pantulan ke koordinat lapangan, tentukan dalam atau luar dan sisi lapangan.

    TODO(decision): `side` memakai separuh lapangan, y < L/2 = "home" (dekat kamera acuan).
    Pemetaan tim ke sisi lapangan ada di backend, bukan di sini.
    """
    cx, cy = mapper.to_court(candidate.point.x, candidate.point.y, frame_size)
    geo = mapper.geometry
    return Landing(
        t_ms=candidate.point.t_ms,
        in_bounds=mapper.is_inside(candidate.point.x, candidate.point.y, frame_size),
        side="home" if cy < geo.length_m / 2 else "away",
        confidence=min(
            p.confidence for p in (*candidate.before, candidate.point, *candidate.after)
        ),
        court_xy=(cx, cy),
    )

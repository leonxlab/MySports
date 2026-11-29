"""Buat klip padel sintetis + kalibrasi + kunci jawaban, untuk uji ujung-ke-ujung tanpa rekaman nyata.

Pemakaian (dari folder yolo-service):
    python -m scripts.make_synthetic_padel
    python -m scripts.run_detector padel tmp/padel_synthetic.mp4 --calibration tmp/padel_synthetic.calibration.json

Lapangan 10 x 20 m digambar dalam perspektif, bola memantul di lantai (dalam dan luar) dan sekali di
dinding samping. Ini BUKAN pengganti klip nyata: bola gambar jauh lebih mudah dikenali dari bola asli,
jadi hasilnya tidak boleh dicatat di docs/benchmarks.md.
"""

import json
from pathlib import Path

import cv2
import numpy as np

from app.modules.calibration.points import apply_homography, compute_homography

W, H, FPS = 1280, 720, 30
COURT_W, COURT_L = 10.0, 20.0
# Sudut lapangan dalam piksel, urutan kontrak: dekat kiri, dekat kanan, jauh kanan, jauh kiri.
CORNERS_PX = [(160.0, 690.0), (1120.0, 690.0), (850.0, 150.0), (430.0, 150.0)]
CORNERS_M = [(0.0, 0.0), (COURT_W, 0.0), (COURT_W, COURT_L), (0.0, COURT_L)]
H_COURT = compute_homography(CORNERS_M, CORNERS_PX)
OUT = Path("tmp")

# Rally: (titik awal pukulan pertama, titik pantul, jenis). Pukulan berikutnya mulai dari posisi bola terakhir.
SHOTS = [
    ((5.0, 3.0), (4.0, 15.0), "floor"),  # dalam, sisi away
    ((4.0, 15.0), (6.0, 5.0), "floor"),  # dalam, sisi home
    ((6.0, 5.0), (0.1, 12.0), "wall"),  # menghantam dinding kiri, arah x berbalik
    ((2.0, 13.0), (7.0, 4.0), "floor"),  # dalam, sisi home
    ((7.0, 4.0), (5.0, 21.2), "floor"),  # lewat garis belakang: luar
]


def px(x: float, y: float) -> tuple[float, float]:
    return apply_homography(H_COURT, x, y)


def meters_to_px(x: float, y: float) -> float:
    """Skala lokal: berapa piksel untuk 1 meter melintang di kedalaman y."""
    a, b = px(x, y), px(x + 1.0, y)
    return float(np.hypot(b[0] - a[0], b[1] - a[1]))


def draw_court(frame: np.ndarray) -> None:
    frame[:] = (40, 70, 40)
    poly = np.array([px(x, y) for x, y in CORNERS_M], dtype=np.int32)
    cv2.fillPoly(frame, [poly], (150, 90, 30))  # biru padel (BGR)
    lines = [
        ((0, 0), (10, 0)),
        ((10, 0), (10, 20)),
        ((10, 20), (0, 20)),
        ((0, 20), (0, 0)),
        ((0, 3), (10, 3)),
        ((0, 17), (10, 17)),
        ((5, 3), (5, 17)),
    ]
    for a, b in lines:
        cv2.line(
            frame, tuple(int(v) for v in px(*a)), tuple(int(v) for v in px(*b)), (240, 240, 240), 2
        )
    n1, n2 = px(0, 10), px(10, 10)
    cv2.line(frame, (int(n1[0]), int(n1[1])), (int(n2[0]), int(n2[1])), (30, 30, 30), 3)  # jaring


def ball_frames() -> tuple[list[tuple[float, float, float]], list[dict]]:
    """Posisi bola per frame (x lapangan, y lapangan, tinggi m) dan kunci jawaban pantulan."""
    positions: list[tuple[float, float, float]] = []
    truth: list[dict] = []
    cur = (
        *SHOTS[0][0],
        1.0,
    )  # posisi bola sekarang: pukulan berikutnya mulai dari sini (tanpa lompatan)
    for _, land, kind in SHOTS:
        start, h0 = cur[:2], cur[2]
        n = int(1.2 * FPS)  # 1.2 detik per pukulan
        for i in range(1, n):
            s = i / (n - 1)
            x = start[0] + (land[0] - start[0]) * s
            y = start[1] + (land[1] - start[1]) * s
            h = h0 * (1 - s) + 2.0 * s * (1 - s)  # dari tinggi pukulan, puncak ~1.5 m, mendarat 0 m
            positions.append((x, y, max(h, 0.0)))
        truth.append(
            {
                "t_ms": int((len(positions) - 1) * 1000 / FPS),
                "court_x": land[0],
                "court_y": land[1],
                "kind": kind,
                "in_bounds": 0 <= land[0] <= COURT_W and 0 <= land[1] <= COURT_L,
            }
        )
        # Setelah pantul, bola naik sebentar. Dinding membalik arah x, lantai melanjutkan arah.
        dx = (land[0] - start[0]) / n
        dy = (land[1] - start[1]) / n
        if kind == "wall":
            dx = -dx
        for i in range(1, 8):
            positions.append((land[0] + dx * i, land[1] + dy * i, 0.12 * i))
        cur = positions[-1]
    return positions, truth


def main() -> None:
    OUT.mkdir(exist_ok=True)
    video = OUT / "padel_synthetic.mp4"
    writer = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    background = np.zeros((H, W, 3), dtype=np.uint8)
    draw_court(background)

    positions, truth = ball_frames()
    for x, y, h in positions:
        frame = background.copy()
        gx, gy = px(x, y)
        scale = meters_to_px(x, y)
        radius = max(int(scale * 0.25), 7)  # dibesarkan dari 6.5 cm supaya terlihat
        cy = gy - h * scale
        cv2.ellipse(frame, (int(gx), int(gy)), (radius, radius // 3), 0, 0, 360, (20, 40, 20), -1)
        cv2.circle(frame, (int(gx), int(cy)), radius, (40, 230, 220), -1)  # kuning hijau
        cv2.circle(
            frame,
            (int(gx - radius / 3), int(cy - radius / 3)),
            max(radius // 3, 2),
            (200, 255, 255),
            -1,
        )
        writer.write(frame)
    writer.release()

    calibration = {
        "version": 1,
        "sport": "padel",
        "layout": "standard",
        "cameras": {
            "home": {
                "frame": {"width": W, "height": H},
                "court_corners": [{"x": x, "y": y} for x, y in CORNERS_PX],
                "targets": [],
                "marked_at": "2026-11-27T00:00:00Z",
            }
        },
    }
    (OUT / "padel_synthetic.calibration.json").write_text(json.dumps(calibration, indent=2))
    (OUT / "padel_synthetic.truth.json").write_text(json.dumps(truth, indent=2))
    print(f"{video}: {len(positions)} frame, {len(positions) / FPS:.1f} detik")
    for t in truth:
        print(
            f"  pantul {t['kind']:5} t={t['t_ms']:5} ms  lapangan=({t['court_x']}, {t['court_y']})  in={t['in_bounds']}"
        )


if __name__ == "__main__":
    main()

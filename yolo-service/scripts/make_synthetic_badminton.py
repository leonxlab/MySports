"""Buat klip bulu tangkis sintetis + kalibrasi + kunci jawaban, untuk uji ujung-ke-ujung tanpa rekaman nyata.

Pemakaian (dari folder yolo-service):
    python -m scripts.make_synthetic_badminton
    python -m scripts.run_detector badminton tmp/badminton_synthetic.mp4 \
        --calibration tmp/badminton_synthetic.calibration.json

Lapangan ganda 6.10 x 13.40 m digambar dalam perspektif. Tiap rally: kok terbang, jatuh, diam di
lantai, lalu diambil pemain (hilang dari layar) sebelum servis berikutnya. Termasuk kok tepat di
garis (masuk) dan kok keluar. Kok gambar jauh lebih mudah dikenali dari kok asli, jadi hasilnya
tidak boleh dicatat di docs/benchmarks.md.
"""

import json
from pathlib import Path

import cv2
import numpy as np

from app.modules.calibration.points import apply_homography, compute_homography

W, H, FPS = 1280, 720, 30
COURT_W, COURT_L = 6.10, 13.40
NET_Y = COURT_L / 2
# Sudut lapangan ganda dalam piksel, urutan kontrak: dekat kiri, dekat kanan, jauh kanan, jauh kiri.
CORNERS_PX = [(300.0, 680.0), (980.0, 680.0), (800.0, 170.0), (480.0, 170.0)]
CORNERS_M = [(0.0, 0.0), (COURT_W, 0.0), (COURT_W, COURT_L), (0.0, COURT_L)]
H_COURT = compute_homography(CORNERS_M, CORNERS_PX)
OUT = Path("tmp")

# Rally: (titik pukul lapangan, titik jatuh lapangan). Masuk/keluar dihitung dari batas lapangan ganda.
RALLIES = [
    ((3.0, 2.0), (2.0, 11.0)),  # dalam, sisi away
    ((2.5, 12.0), (4.5, 2.5)),  # dalam, sisi home
    ((3.0, 3.0), (3.0, 13.75)),  # lewat garis belakang jauh: keluar
    ((2.0, 11.5), (6.40, 4.0)),  # lewat garis samping kanan: keluar
    ((3.5, 10.0), (3.05, 0.02)),  # di garis belakang dekat: masuk (menyentuh garis)
]
FLIGHT_S, REST_S, HIDDEN_S = 1.4, 0.8, 0.4
HIT_H, APEX_H = 1.5, 3.5  # meter
# Kok turun di kecepatan terminal sekitar 5 m/s: 3.5 m butuh 0.7 detik = separuh penerbangan.
RISE_FRAC = 1 - (APEX_H / 5.0) / FLIGHT_S


def px(x: float, y: float) -> tuple[float, float]:
    return apply_homography(H_COURT, x, y)


def meters_to_px(x: float, y: float) -> float:
    a, b = px(x, y), px(x + 1.0, y)
    return float(np.hypot(b[0] - a[0], b[1] - a[1]))


def draw_court(frame: np.ndarray) -> None:
    frame[:] = (60, 55, 50)
    poly = np.array([px(x, y) for x, y in CORNERS_M], dtype=np.int32)
    cv2.fillPoly(frame, [poly], (70, 120, 40))  # hijau lapangan (BGR)
    short_near, short_far = NET_Y - 1.98, NET_Y + 1.98
    lines = [
        ((0, 0), (COURT_W, 0)),
        ((COURT_W, 0), (COURT_W, COURT_L)),
        ((COURT_W, COURT_L), (0, COURT_L)),
        ((0, COURT_L), (0, 0)),
        ((0.46, 0), (0.46, COURT_L)),
        ((COURT_W - 0.46, 0), (COURT_W - 0.46, COURT_L)),  # tunggal
        ((0, short_near), (COURT_W, short_near)),
        ((0, short_far), (COURT_W, short_far)),
        ((0, 0.76), (COURT_W, 0.76)),
        ((0, COURT_L - 0.76), (COURT_W, COURT_L - 0.76)),  # servis ganda
        ((COURT_W / 2, 0), (COURT_W / 2, short_near)),
        ((COURT_W / 2, short_far), (COURT_W / 2, COURT_L)),
    ]
    for a, b in lines:
        p1 = tuple(int(v) for v in px(*a))
        p2 = tuple(int(v) for v in px(*b))
        cv2.line(frame, p1, p2, (235, 235, 235), 2)
    # Net: tiang 1.55 m, pita putih di atas.
    left, right = px(-0.1, NET_Y), px(COURT_W + 0.1, NET_Y)
    h_l, h_r = 1.55 * meters_to_px(0, NET_Y), 1.55 * meters_to_px(COURT_W, NET_Y)
    net = np.array(
        [left, right, (right[0], right[1] - h_r), (left[0], left[1] - h_l)], dtype=np.int32
    )
    overlay = frame.copy()
    cv2.fillPoly(overlay, [net], (30, 30, 30))
    cv2.addWeighted(overlay, 0.45, frame, 0.55, 0, frame)
    cv2.line(
        frame,
        (int(left[0]), int(left[1] - h_l)),
        (int(right[0]), int(right[1] - h_r)),
        (245, 245, 245),
        3,
    )
    for (x, y), h in ((left, h_l), (right, h_r)):
        cv2.line(frame, (int(x), int(y)), (int(x), int(y - h)), (20, 20, 20), 4)


def draw_shuttle(frame: np.ndarray, x: float, y: float, h: float) -> None:
    gx, gy = px(x, y)
    scale = meters_to_px(x, y)
    r = max(int(scale * 0.09), 6)  # gabus dibesarkan supaya terlihat
    cy = gy - r - h * scale  # dasar gabus menyentuh lantai saat h = 0
    cv2.ellipse(
        frame, (int(gx), int(gy)), (r, max(r // 3, 2)), 0, 0, 360, (40, 60, 30), -1
    )  # bayangan
    skirt = np.array(
        [
            (gx - r * 1.6, cy - r * 2.4),
            (gx + r * 1.6, cy - r * 2.4),
            (gx + r * 0.7, cy),
            (gx - r * 0.7, cy),
        ],
        dtype=np.int32,
    )
    cv2.fillPoly(frame, [skirt], (225, 225, 225))  # bulu
    cv2.circle(frame, (int(gx), int(cy)), r, (250, 250, 250), -1)  # gabus
    cv2.circle(frame, (int(gx - r / 3), int(cy - r / 3)), max(r // 3, 2), (200, 200, 200), -1)


def frames() -> tuple[list[tuple[float, float, float] | None], list[dict]]:
    """Posisi kok per frame (x, y, tinggi m) atau None bila tidak terlihat, plus kunci jawaban."""
    out: list[tuple[float, float, float] | None] = []
    truth: list[dict] = []
    for start, land in RALLIES:
        n = int(FLIGHT_S * FPS)
        for i in range(n):
            t = i / (n - 1)
            # Hambatan bulu: kecepatan horizontal turun eksponensial, jadi kok hampir berhenti
            # mendatar di akhir dan jatuh hampir vertikal.
            f = (1 - np.exp(-4 * t)) / (1 - np.exp(-4))
            x = start[0] + (land[0] - start[0]) * f
            y = start[1] + (land[1] - start[1]) * f
            if t <= RISE_FRAC:  # naik dari tinggi pukul ke puncak, melambat
                u = t / RISE_FRAC
                h = HIT_H + (APEX_H - HIT_H) * (1 - (1 - u) ** 2)
            else:  # turun di kecepatan terminal (konstan) sampai lantai
                h = APEX_H * (1 - (t - RISE_FRAC) / (1 - RISE_FRAC))
            out.append((x, y, max(h, 0.0)))
        truth.append(
            {
                "t_ms": int((len(out) - 1) * 1000 / FPS),
                "court_x": land[0],
                "court_y": land[1],
                "kind": "floor",
                "in_bounds": -0.05 <= land[0] <= COURT_W + 0.05
                and -0.05 <= land[1] <= COURT_L + 0.05,
            }
        )
        out.extend([(land[0], land[1], 0.0)] * int(REST_S * FPS))  # diam di lantai
        out.extend([None] * int(HIDDEN_S * FPS))  # diambil pemain
    return out, truth


def main() -> None:
    OUT.mkdir(exist_ok=True)
    video = OUT / "badminton_synthetic.mp4"
    writer = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    background = np.zeros((H, W, 3), dtype=np.uint8)
    draw_court(background)
    positions, truth = frames()
    for pos in positions:
        frame = background.copy()
        if pos is not None:
            draw_shuttle(frame, *pos)
        writer.write(frame)
    writer.release()

    calibration = {
        "version": 1,
        "sport": "badminton",
        "layout": "doubles",
        "cameras": {
            "home": {
                "frame": {"width": W, "height": H},
                "court_corners": [{"x": x, "y": y} for x, y in CORNERS_PX],
                "targets": [],
                "marked_at": "2026-11-27T00:00:00Z",
            }
        },
    }
    (OUT / "badminton_synthetic.calibration.json").write_text(json.dumps(calibration, indent=2))
    (OUT / "badminton_synthetic.truth.json").write_text(json.dumps(truth, indent=2))
    print(f"{video}: {len(positions)} frame, {len(positions) / FPS:.1f} detik")
    for t in truth:
        print(
            f"  mendarat t={t['t_ms']:5} ms  lapangan=({t['court_x']}, {t['court_y']})  in={t['in_bounds']}"
        )


if __name__ == "__main__":
    main()

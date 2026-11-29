"""Pelacak kok berbasis gerak (tanpa model), dipakai selama bobot `badminton.pt` belum ada.

YOLO COCO tidak punya kelas kok dan tidak mengenalinya sama sekali, jadi fallback COCO seperti di
padel tidak berguna di sini. Pendekatan klasik (latar belakang dipelajari, benda kecil terang dicari)
cocok untuk kamera badminton yang diam:
  - pemain adalah gumpalan besar, disaring lewat luas maksimum
  - kok kecil dan putih, disaring lewat luas dan kecerahan
  - latar dipelajari LAMBAT (`history` panjang), jadi kok yang diam di lantai tetap terdeteksi sebagai
    latar depan beberapa detik. Itu yang dibutuhkan `find_landings` (bergerak lalu diam).

Batasan: kamera harus diam, garis putih yang bergetar atau sepatu putih bisa jadi kandidat palsu
(dipilih yang paling dekat posisi kok sebelumnya). Ini bukan pengganti model terlatih.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from app.modules.badminton.landing import TrackPoint


@dataclass(frozen=True)
class MotionSettings:
    history: int = 600  # frame; makin panjang makin lama kok diam tetap terlihat
    var_threshold: float = 25.0
    min_area_px: float = 12.0
    max_area_frac: float = 0.0015  # dari luas frame; pemain jauh lebih besar dari ini
    max_side_frac: float = 0.06  # sisi terpanjang kotak, dari lebar frame
    min_brightness: float = 160.0  # rata-rata abu-abu piksel kandidat (kok putih)
    max_jump_frac: float = 0.15  # lompatan maksimum antar frame, dari lebar frame


class MotionShuttleTracker:
    def __init__(self, settings: MotionSettings | None = None):
        self.settings = settings or MotionSettings()

    def track(
        self, video_path: Path, start_offset_ms: int
    ) -> tuple[list[TrackPoint], tuple[int, int]]:
        import cv2
        import numpy as np

        s = self.settings
        cap = cv2.VideoCapture(str(video_path))
        track: list[TrackPoint] = []
        try:
            fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            subtractor = cv2.createBackgroundSubtractorMOG2(
                history=s.history, varThreshold=s.var_threshold, detectShadows=False
            )
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            max_area = s.max_area_frac * width * height
            max_side = s.max_side_frac * width
            max_jump = s.max_jump_frac * width
            last: TrackPoint | None = None
            frame_idx = -1
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                frame_idx += 1
                mask = subtractor.apply(frame)
                mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

                candidates: list[tuple[float, float, float]] = []  # (x, y bawah, kecerahan)
                for contour in contours:
                    area = cv2.contourArea(contour)
                    x, y, w, h = cv2.boundingRect(contour)
                    if not (s.min_area_px <= area <= max_area) or max(w, h) > max_side:
                        continue
                    # Hanya piksel terang di dalam gumpalan: gumpalan latar depan ikut mencakup
                    # bayangan gelap kok, yang menggeser titik sentuh beberapa cm keluar garis.
                    blob = np.zeros((h, w), np.uint8)
                    cv2.drawContours(blob, [contour], -1, 255, -1, offset=(-x, -y))
                    ys, xs = np.nonzero(
                        (blob > 0) & (gray[y : y + h, x : x + w] >= s.min_brightness)
                    )
                    if len(ys) < s.min_area_px / 2:
                        continue
                    brightness = float(gray[y : y + h, x : x + w][ys, xs].mean())
                    candidates.append((x + float(xs.mean()), float(y + ys.max() + 1), brightness))
                if not candidates:
                    continue

                if last is not None:
                    lx, ly = last.x, last.y
                    near = [c for c in candidates if np.hypot(c[0] - lx, c[1] - ly) <= max_jump]
                    best = min(near or candidates, key=lambda c: np.hypot(c[0] - lx, c[1] - ly))
                else:
                    best = max(candidates, key=lambda c: c[2])
                point = TrackPoint(
                    t_ms=start_offset_ms + int(frame_idx * 1000 / fps),
                    x=best[0],
                    y=best[1],  # tepi bawah = titik sentuh lantai
                    confidence=round(min(best[2] / 255.0, 1.0), 3),
                )
                track.append(point)
                last = point
        finally:
            cap.release()
        return track, (width, height)

"""Kerangka bersama web demo per cabang: unggah video, putar video, klip contoh, kalibrasi, analisis.

Tiap cabang (demo/padel, demo/badminton) hanya menyediakan `DemoSport`: cara membuat klip contoh dan
fungsi analisis yang memanggil detektor aslinya. Hanya untuk demo lokal: tanpa auth, berkas disimpan
di tmp/<cabang>_demo, satu analisis berjalan pada satu waktu.
"""

from __future__ import annotations

import argparse
import json
import re
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.device import gpu_info, resolve_device
from app.modules.calibration.points import CourtMapper, parse_calibration

SHARED = Path(__file__).parent / "shared"
SAMPLE_ID = "sample"
MAX_UPLOAD_BYTES = 300 * 1024 * 1024
MAX_SECONDS = 120  # klip lebih panjang ditolak supaya demo tetap responsif
ID_RE = re.compile(r"^(sample|[0-9a-f]{32})$")
EXTENSIONS = {"video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov"}


@dataclass(frozen=True)
class DemoSport:
    sport: str  # nilai `sport` di kontrak kalibrasi
    title: str
    static_dir: Path
    layouts: tuple[str, ...]  # layout kalibrasi yang boleh dipilih, yang pertama bawaan
    # Membuat klip contoh bila perlu; mengembalikan (video mp4, berkas kalibrasi json).
    make_sample: Callable[[], tuple[Path, Path]]
    # (path video, mapper, kalibrasi, video_id) -> hasil analisis untuk halaman.
    analyze: Callable[[Path, CourtMapper, dict, str], dict]
    # Teks perangkat pelacak yang ditampilkan di halaman (mis. bobot YOLO atau pelacak gerak).
    tracker_info: Callable[[], str] = lambda: ""


class AnalyzeRequest(BaseModel):
    # Urutan kontrak kalibrasi: dekat kiri, dekat kanan, jauh kanan, jauh kiri (piksel frame video).
    corners: list[tuple[float, float]] = Field(min_length=4, max_length=4)
    layout: str | None = None


def probe(path: Path) -> dict:
    import cv2

    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise HTTPException(400, "berkas bukan video yang bisa dibaca OpenCV")
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    finally:
        cap.release()
    return {
        "fps": fps,
        "frames": frames,
        "duration_s": frames / fps,
        "width": width,
        "height": height,
    }


def to_webm(src: Path, dst: Path) -> None:
    """Salin video ke WebM VP8: mp4v dari OpenCV tidak bisa diputar browser, H.264 butuh openh264."""
    import cv2

    cap = cv2.VideoCapture(str(src))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    size = (int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))
    out = cv2.VideoWriter(str(dst), cv2.VideoWriter_fourcc(*"VP80"), fps, size)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            out.write(frame)
    finally:
        cap.release()
        out.release()


def segment_id_for(video_id: str) -> uuid.UUID:
    """ID segmen deterministik per video, supaya event_id sama bila video dianalisis ulang."""
    return uuid.uuid5(uuid.NAMESPACE_URL, f"peluit-demo:{video_id}")


def create_demo_app(cfg: DemoSport) -> FastAPI:
    work = settings.tmp_dir / f"{cfg.sport}_demo"
    lock = threading.Lock()  # model dan pelacak tidak aman dipakai paralel
    app = FastAPI(title=f"Peluit - {cfg.title}")

    def video_path(video_id: str) -> Path:
        if not ID_RE.match(video_id):
            raise HTTPException(400, "video_id tidak sah")
        matches = sorted(work.glob(f"{video_id}.*"))
        if not matches:
            raise HTTPException(404, "video tidak ditemukan")
        return matches[0]

    @app.get("/")
    def index():
        return FileResponse(cfg.static_dir / "index.html")

    @app.get("/api/info")
    def info():
        return {
            "device": resolve_device(),
            "gpu": gpu_info(),
            "layouts": list(cfg.layouts),
            "tracker": cfg.tracker_info(),
        }

    @app.get("/api/sample")
    def sample():
        work.mkdir(parents=True, exist_ok=True)
        src, cal_path = cfg.make_sample()
        dst = work / f"{SAMPLE_ID}.webm"
        if not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:
            to_webm(src, dst)
        cal = json.loads(cal_path.read_text())
        corners = [[c["x"], c["y"]] for c in cal["cameras"]["home"]["court_corners"]]
        return {
            "video_id": SAMPLE_ID,
            "url": f"/api/video/{SAMPLE_ID}",
            "corners": corners,
            "layout": cal["layout"],
            **probe(dst),
        }

    @app.post("/api/upload")
    async def upload(request: Request):
        """Badan permintaan = isi berkas mentah (tanpa multipart, jadi tidak butuh python-multipart)."""
        ext = EXTENSIONS.get(request.headers.get("content-type", "").split(";")[0].strip())
        if ext is None:
            raise HTTPException(415, f"jenis berkas didukung: {', '.join(EXTENSIONS)}")
        work.mkdir(parents=True, exist_ok=True)
        video_id = uuid.uuid4().hex
        path = work / f"{video_id}{ext}"
        size = 0
        with path.open("wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    f.close()
                    path.unlink(missing_ok=True)
                    raise HTTPException(413, f"berkas lebih dari {MAX_UPLOAD_BYTES // 2**20} MB")
                f.write(chunk)
        try:
            meta = probe(path)
        except HTTPException:
            path.unlink(missing_ok=True)
            raise
        if meta["duration_s"] > MAX_SECONDS:
            path.unlink(missing_ok=True)
            raise HTTPException(413, f"klip lebih dari {MAX_SECONDS} detik, potong dulu")
        return {"video_id": video_id, "url": f"/api/video/{video_id}", **meta}

    @app.get("/api/video/{video_id}")
    def video(video_id: str):
        return FileResponse(video_path(video_id))  # mendukung Range, jadi seek di <video> jalan

    @app.post("/api/analyze/{video_id}")
    def analyze(video_id: str, body: AnalyzeRequest):
        path = video_path(video_id)
        layout = body.layout or cfg.layouts[0]
        if layout not in cfg.layouts:
            raise HTTPException(422, f"layout harus salah satu dari {list(cfg.layouts)}")
        meta = probe(path)
        calibration = {
            "version": 1,
            "sport": cfg.sport,
            "layout": layout,
            "cameras": {
                "home": {
                    "frame": {"width": meta["width"], "height": meta["height"]},
                    "court_corners": [
                        {"x": max(x, 0.0), "y": max(y, 0.0)} for x, y in body.corners
                    ],
                    "targets": [],
                    "marked_at": "2026-11-27T00:00:00Z",
                }
            },
        }
        try:
            mapper = CourtMapper.from_calibration(parse_calibration(calibration), "home")
        except ValueError as exc:
            raise HTTPException(422, f"sudut lapangan tidak sah: {exc}") from exc
        with lock:
            result = cfg.analyze(path, mapper, calibration, video_id)
        return {"fps": meta["fps"], "frames": meta["frames"], "layout": layout, **result}

    app.mount("/static", StaticFiles(directory=cfg.static_dir), name="static")
    app.mount("/shared", StaticFiles(directory=SHARED), name="shared")
    return app


def run(app: FastAPI, title: str, default_port: int) -> None:
    import uvicorn

    parser = argparse.ArgumentParser(description=f"Web {title} Peluit")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=default_port)
    args = parser.parse_args()
    print(f"{title}: http://{args.host}:{args.port}")
    uvicorn.run(app, host=args.host, port=args.port)

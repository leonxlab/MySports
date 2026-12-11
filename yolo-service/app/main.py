from fastapi import FastAPI

from app.core.detector import registry, segment_processing_sports
from app.core.device import gpu_info
from app.live import router as live_router
from app.modules import load_all

load_all()

app = FastAPI(title="Peluit YOLO service")
app.include_router(live_router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/gpu")
def gpu():
    return gpu_info()


@app.get("/detectors")
def detectors():
    sports = sorted(registry().keys())
    return {
        # semua cabang terdaftar (model bisa dimuat untuk demo deteksi live)
        "sports": sports,
        "liveDetection": sports,
        # hanya cabang yang benar-benar menghasilkan event dari segmen rekaman
        "segmentProcessing": segment_processing_sports(),
    }

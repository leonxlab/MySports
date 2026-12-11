"""Worker YOLO: python -m app.worker"""

import logging
import signal
import socket
from collections.abc import Callable
from pathlib import Path
from threading import Event
from uuid import UUID, uuid4

from app.core.backend_client import post_events
from app.core.config import settings
from app.core.detector import SegmentContext, SportDetector, registry
from app.core.device import resolve_device
from app.core.errors import DetectorNotImplemented, SessionSportMissing, SportNotSupported
from app.core.events import DetectionEvent
from app.core.supabase_client import get_supabase
from app.modules import load_all
from app.modules.jobs import queue
from app.modules.jobs.metrics import start_metrics_server
from app.modules.jobs.runner import Metrics, SegmentWorker, event_context_offset, run_worker
from app.modules.play_activity.activity import measure_activity

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("worker")


class BackendAdapter:
    def post_events(self, events: list[DetectionEvent]) -> None:
        post_events(events)


def build_context(segment: dict) -> SegmentContext:
    """Gabungkan baris video_segments dengan sesi dan perangkatnya."""
    sb = get_supabase()
    session = (
        sb.table("device_sessions")
        .select("*")
        .eq("id", segment["session_id"])
        .single()
        .execute()
        .data
    )
    device = (
        sb.table("session_devices")
        .select("role")
        .eq("id", segment["device_id"])
        .single()
        .execute()
        .data
    )
    match_sport = None
    if session.get("match_id"):
        match = (
            sb.table("matches")
            .select("sport")
            .eq("id", session["match_id"])
            .single()
            .execute()
            .data
        )
        match_sport = match["sport"]
    # device_sessions.sport nullable (migrasi 20261112100000); sport match lebih diutamakan.
    sport = match_sport or session.get("sport")
    if not sport:
        # Jangan menebak cabang: detektor yang salah akan diam-diam menghasilkan event keliru.
        raise SessionSportMissing("session has no sport (neither match nor session)")
    return SegmentContext(
        segment_id=UUID(segment["id"]),
        session_id=UUID(segment["session_id"]),
        match_id=UUID(session["match_id"]) if session.get("match_id") else None,
        camera="home" if device["role"] == "camera_home" else "away",
        sport=sport,
        start_offset_ms=event_context_offset(segment),
        calibration=session.get("calibration") or {},
    )


def make_detector_loader(device: str, models_dir: Path) -> Callable[[str], SportDetector]:
    """Muat detektor sekali per cabang; tolak cabang yang belum bisa memproses segmen."""
    detectors: dict[str, SportDetector] = {}

    def load_detector(sport: str) -> SportDetector:
        if sport not in detectors:
            detector_type = registry().get(sport)
            if detector_type is None:
                raise SportNotSupported(f"unsupported sport: {sport}")
            if not detector_type.segment_processing_implemented:
                # Cek sebelum load() supaya bobot tidak dimuat ke GPU untuk segmen yang pasti gagal.
                raise DetectorNotImplemented(f"{sport} segment processing is not implemented")
            detectors[sport] = detector_type(device, models_dir)
            detectors[sport].load()
        return detectors[sport]

    return load_detector


def main() -> None:
    load_all()
    device = resolve_device()
    worker_id = f"{socket.gethostname()}-{uuid4().hex[:6]}"
    log.info("worker started", extra={"worker_id": worker_id, "device": device})
    settings.tmp_dir.mkdir(parents=True, exist_ok=True)

    load_detector = make_detector_loader(device, settings.models_dir)

    metrics = Metrics()
    worker = SegmentWorker(
        worker_id=worker_id,
        tmp_dir=settings.tmp_dir,
        queue=queue,
        storage=queue,
        backend=BackendAdapter(),
        build_context=build_context,
        load_detector=load_detector,
        measure_activity=measure_activity,
        metrics=metrics,
        gpu_memory_release_fraction=settings.gpu_memory_release_fraction,
    )
    stop = Event()
    signal.signal(signal.SIGTERM, lambda _signum, _frame: stop.set())
    signal.signal(signal.SIGINT, lambda _signum, _frame: stop.set())
    metrics_server, metrics_thread = start_metrics_server(
        metrics, queue, host=settings.metrics_host
    )
    try:
        run_worker(worker, queue, stop, settings.poll_interval_seconds)
    finally:
        metrics_server.should_exit = True
        metrics_thread.join(timeout=5)


if __name__ == "__main__":
    main()

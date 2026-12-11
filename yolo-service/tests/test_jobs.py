from pathlib import Path
from threading import Event
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.detector import SegmentContext, SportDetector
from app.core.errors import DetectorNotImplemented, SessionSportMissing
from app.modules.jobs import runner
from app.modules.jobs.metrics import create_metrics_app


class FakeQueue:
    def __init__(self, status: str = "done") -> None:
        self.status = status
        self.done = False
        self.failed: list[tuple[str, str, int]] = []
        self.final_flags: list[bool] = []
        self.stale_requeue_timeouts: list[int] = []

    def claim_next(self, worker_id: str) -> dict | None:
        return {
            "id": "segment-1",
            "session_id": str(uuid4()),
            "device_id": "device-1",
            "storage_path": "session/segment.mp4",
            "size_bytes": 4,
            "attempts": 2,
        }

    def mark_done(self, segment_id: str) -> None:
        self.done = True

    def mark_failed(
        self, segment_id: str, error: str, attempts: int, final: bool = False
    ) -> str:
        self.failed.append((segment_id, error, attempts))
        self.final_flags.append(final)
        return "failed" if final else self.status

    def requeue_stale_segments(self, stale_seconds: int) -> int:
        self.stale_requeue_timeouts.append(stale_seconds)
        return 0

    def queue_depth(self) -> int:
        return 0


class FakeStorage:
    def __init__(self, content: bytes = b"data") -> None:
        self.content = content
        self.deleted: list[str] = []

    def download(self, storage_path: str) -> bytes:
        return self.content

    def delete_segment(self, storage_path: str) -> None:
        self.deleted.append(storage_path)


class FakeBackend:
    def __init__(self, failure: bool = False) -> None:
        self.failure = failure

    def post_events(self, events: list) -> None:
        if self.failure:
            raise OSError("network unavailable")


class FakeDetector(SportDetector):
    sport = "futsal"

    def load(self) -> None:
        pass

    def process(self, video_path: Path, ctx: SegmentContext) -> list:
        assert video_path.exists()
        return []


def build_worker(
    tmp_path: Path,
    queue: FakeQueue,
    storage: FakeStorage,
    backend: FakeBackend,
) -> runner.SegmentWorker:
    context = SegmentContext(
        segment_id=uuid4(),
        session_id=uuid4(),
        match_id=None,
        camera="home",
        sport="futsal",
    )
    return runner.SegmentWorker(
        worker_id="test-worker",
        tmp_dir=tmp_path,
        queue=queue,
        storage=storage,
        backend=backend,
        build_context=lambda _segment: context,
        load_detector=lambda _sport: FakeDetector("cpu", tmp_path),
        measure_activity=lambda _path, _context: None,
        metrics=runner.Metrics(),
    )


def test_success_deletes_video_marks_done_and_cleans_tmp(tmp_path: Path) -> None:
    queue = FakeQueue()
    storage = FakeStorage()
    worker = build_worker(tmp_path, queue, storage, FakeBackend())

    assert worker.process_next()
    assert queue.done
    assert storage.deleted == ["session/segment.mp4"]
    assert list(tmp_path.iterdir()) == []


def test_temporary_backend_failure_requeues_without_deleting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runner, "RETRY_BASE_SECONDS", 0)
    queue = FakeQueue(status="queued")
    storage = FakeStorage()
    worker = build_worker(tmp_path, queue, storage, FakeBackend(failure=True))

    assert worker.process_next()
    assert queue.failed == [("segment-1", "OSError", 2)]
    assert storage.deleted == []
    assert list(tmp_path.iterdir()) == []


def test_permanent_failure_deletes_segment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(runner, "RETRY_BASE_SECONDS", 0)
    queue = FakeQueue(status="failed")
    storage = FakeStorage()
    worker = build_worker(tmp_path, queue, storage, FakeBackend(failure=True))

    assert worker.process_next()
    assert queue.failed == [("segment-1", "OSError", 2)]
    assert storage.deleted == ["session/segment.mp4"]
    assert list(tmp_path.iterdir()) == []


def test_event_offset_is_zero_until_devices_supplies_it() -> None:
    assert runner.event_context_offset({"seq": 5}) == 0
    assert runner.event_context_offset({"start_offset_ms": 12_500}) == 12_500


def test_shutdown_waits_for_current_segment(tmp_path: Path) -> None:
    stop = Event()
    queue = FakeQueue()
    storage = FakeStorage()

    class StopBackend:
        def post_events(self, events: list) -> None:
            stop.set()

    worker = build_worker(tmp_path, queue, storage, StopBackend())
    runner.run_worker(worker, queue, stop, poll_seconds=0)

    assert queue.done
    assert storage.deleted == ["session/segment.mp4"]
    assert queue.stale_requeue_timeouts == [1800]


def test_metrics_endpoint_reports_queue_and_processing_counts() -> None:
    queue = FakeQueue()
    metrics = runner.Metrics()
    metrics.record("done", 2.0)
    metrics.record("failed", 4.0)
    client = TestClient(create_metrics_app(metrics, queue))

    response = client.get("/metrics")

    assert response.status_code == 200
    assert response.json() == {
        "queue_depth": 0,
        "completed": 1,
        "failed": 1,
        "failed_by_code": {},
        "average_process_seconds": 3.0,
    }


# --- B6: error permanen tidak dicoba ulang -------------------------------------------------


class CountingStorage(FakeStorage):
    def __init__(self) -> None:
        super().__init__()
        self.downloads = 0

    def download(self, storage_path: str) -> bytes:
        self.downloads += 1
        return super().download(storage_path)


class NotImplementedDetector(FakeDetector):
    segment_processing_implemented = False

    def process(self, video_path: Path, ctx: SegmentContext) -> list:
        raise AssertionError("process must not run for unimplemented detectors")


class RaisingDetector(FakeDetector):
    def process(self, video_path: Path, ctx: SegmentContext) -> list:
        raise DetectorNotImplemented("futsal segment processing is not implemented")


def _missing_sport(_segment: dict) -> SegmentContext:
    raise SessionSportMissing("session has no sport (neither match nor session)")


def test_session_without_sport_fails_permanently_and_deletes_segment(tmp_path: Path) -> None:
    queue = FakeQueue(status="queued")  # retryable error akan di-requeue; yang ini tidak boleh
    storage = CountingStorage()
    worker = build_worker(tmp_path, queue, storage, FakeBackend())
    worker.build_context = _missing_sport

    assert worker.process_next()

    assert queue.final_flags == [True]
    segment_id, error, attempts = queue.failed[0]
    assert (segment_id, attempts) == ("segment-1", 2)
    assert error.startswith("SESSION_SPORT_MISSING")
    assert storage.downloads == 0  # tidak perlu mengunduh video untuk error permanen
    assert storage.deleted == ["session/segment.mp4"]
    assert not queue.done
    assert worker.metrics.failed == 1
    assert worker.metrics.failed_by_code == {"SESSION_SPORT_MISSING": 1}
    assert list(tmp_path.iterdir()) == []


def test_unimplemented_detector_fails_permanently_without_processing(tmp_path: Path) -> None:
    queue = FakeQueue(status="queued")
    storage = CountingStorage()
    backend_calls: list[list] = []

    class RecordingBackend:
        def post_events(self, events: list) -> None:
            backend_calls.append(events)

    worker = build_worker(tmp_path, queue, storage, RecordingBackend())
    worker.load_detector = lambda _sport: NotImplementedDetector("cpu", tmp_path)

    assert worker.process_next()

    assert queue.final_flags == [True]
    assert queue.failed[0][1].startswith("DETECTOR_NOT_IMPLEMENTED")
    assert backend_calls == []  # tidak ada "nol event" palsu yang dikirim
    assert storage.downloads == 0
    assert storage.deleted == ["session/segment.mp4"]
    assert worker.metrics.snapshot(0)["failed_by_code"] == {"DETECTOR_NOT_IMPLEMENTED": 1}


def test_detector_raising_not_implemented_is_not_retried(tmp_path: Path) -> None:
    queue = FakeQueue(status="queued")
    storage = FakeStorage()
    worker = build_worker(tmp_path, queue, storage, FakeBackend())
    worker.load_detector = lambda _sport: RaisingDetector("cpu", tmp_path)

    assert worker.process_next()

    assert queue.final_flags == [True]
    assert queue.failed[0][1].startswith("DETECTOR_NOT_IMPLEMENTED")
    assert storage.deleted == ["session/segment.mp4"]
    assert list(tmp_path.iterdir()) == []


def test_retryable_errors_still_use_attempt_based_retry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runner, "RETRY_BASE_SECONDS", 0)
    queue = FakeQueue(status="queued")
    worker = build_worker(tmp_path, queue, FakeStorage(), FakeBackend(failure=True))

    assert worker.process_next()

    assert queue.final_flags == [False]
    assert worker.metrics.failed_by_code == {}


def test_tennis_detector_process_raises_instead_of_returning_no_events(tmp_path: Path) -> None:
    from app.modules.tennis.detector import TennisDetector

    detector = TennisDetector("cpu", tmp_path)
    context = SegmentContext(
        segment_id=uuid4(), session_id=uuid4(), match_id=None, camera="home", sport="tennis"
    )

    assert TennisDetector.segment_processing_implemented is False
    with pytest.raises(DetectorNotImplemented):
        detector.process(tmp_path / "clip.mp4", context)


def test_queue_mark_failed_final_skips_remaining_attempts(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.modules.jobs import queue as supabase_queue

    updates: list[dict] = []

    class FakeTable:
        def update(self, values: dict) -> "FakeTable":
            updates.append(values)
            return self

        def eq(self, _column: str, _value: str) -> "FakeTable":
            return self

        def execute(self) -> None:
            return None

    class FakeClient:
        def table(self, _name: str) -> FakeTable:
            return FakeTable()

    monkeypatch.setattr(supabase_queue, "get_supabase", lambda: FakeClient())
    monkeypatch.setattr(supabase_queue.settings, "max_attempts", 3)

    assert supabase_queue.mark_failed("s1", "DETECTOR_NOT_IMPLEMENTED: x", 1, final=True) == "failed"
    assert supabase_queue.mark_failed("s2", "OSError", 1) == "queued"
    assert supabase_queue.mark_failed("s3", "OSError", 3) == "failed"
    assert [update["status"] for update in updates] == ["failed", "queued", "failed"]


# --- B16: cache GPU hanya dikosongkan saat VRAM tertekan -----------------------------------


class FakeCuda:
    def __init__(
        self,
        reserved: int,
        total: int = 1000,
        available: bool = True,
        other_process_used: int = 0,
    ) -> None:
        self.reserved = reserved
        self.total = total
        self.available = available
        # VRAM yang dipakai proses lain di GPU yang sama (mis. api demo live)
        self.other_process_used = other_process_used
        self.empty_cache_calls = 0

    def mem_get_info(self, _device: int) -> tuple[int, int]:
        return self.total - self.reserved - self.other_process_used, self.total

    def is_available(self) -> bool:
        return self.available

    def current_device(self) -> int:
        return 0

    def get_device_properties(self, _device: int) -> SimpleNamespace:
        return SimpleNamespace(total_memory=self.total)

    def memory_reserved(self, _device: int) -> int:
        return self.reserved

    def empty_cache(self) -> None:
        self.empty_cache_calls += 1


def _fake_torch(monkeypatch: pytest.MonkeyPatch, cuda: FakeCuda | None) -> None:
    torch = SimpleNamespace(cuda=cuda) if cuda is not None else None
    monkeypatch.setattr(runner, "_import_torch", lambda: torch)


def test_gpu_cache_kept_below_threshold(monkeypatch: pytest.MonkeyPatch) -> None:
    cuda = FakeCuda(reserved=500)
    _fake_torch(monkeypatch, cuda)

    assert runner.release_gpu_memory(0.85, after_error=False) is False
    assert cuda.empty_cache_calls == 0


def test_gpu_cache_released_above_threshold(monkeypatch: pytest.MonkeyPatch) -> None:
    cuda = FakeCuda(reserved=900)
    _fake_torch(monkeypatch, cuda)

    assert runner.release_gpu_memory(0.85, after_error=False) is True
    assert cuda.empty_cache_calls == 1


def test_gpu_cache_released_after_error_even_below_threshold(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cuda = FakeCuda(reserved=10)
    _fake_torch(monkeypatch, cuda)

    assert runner.release_gpu_memory(0.85, after_error=True) is True
    assert cuda.empty_cache_calls == 1


def test_gpu_release_is_safe_without_torch_or_cuda(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_torch(monkeypatch, None)
    assert runner.release_gpu_memory(0.85, after_error=False) is False
    assert runner.release_gpu_memory(0.85, after_error=True) is True  # gc saja

    cuda = FakeCuda(reserved=999, available=False)
    _fake_torch(monkeypatch, cuda)
    assert runner.release_gpu_memory(0.85, after_error=False) is False
    assert cuda.empty_cache_calls == 0


def test_worker_does_not_empty_cuda_cache_after_every_segment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cuda = FakeCuda(reserved=100)
    _fake_torch(monkeypatch, cuda)
    worker = build_worker(tmp_path, FakeQueue(), FakeStorage(), FakeBackend())

    assert worker.process_next()
    assert worker.process_next()
    assert cuda.empty_cache_calls == 0

    cuda.reserved = 950  # tekanan VRAM melewati ambang 0.85 bawaan
    assert worker.process_next()
    assert cuda.empty_cache_calls == 1


def test_worker_releases_gpu_cache_after_failed_segment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runner, "RETRY_BASE_SECONDS", 0)
    cuda = FakeCuda(reserved=100)
    _fake_torch(monkeypatch, cuda)
    worker = build_worker(tmp_path, FakeQueue(status="queued"), FakeStorage(), FakeBackend(True))

    assert worker.process_next()
    assert cuda.empty_cache_calls == 1

def test_gpu_release_uses_device_wide_pressure_from_other_processes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Cache worker kecil, tetapi api demo live di GPU yang sama memakai sebagian besar VRAM.
    cuda = FakeCuda(reserved=100, other_process_used=800)
    _fake_torch(monkeypatch, cuda)

    assert runner.release_gpu_memory(0.85, after_error=False) is True
    assert cuda.empty_cache_calls == 1


def test_gpu_release_falls_back_to_reserved_without_mem_get_info(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class LegacyCuda(FakeCuda):
        mem_get_info = None  # torch lama tanpa cudaMemGetInfo

    cuda = LegacyCuda(reserved=500, other_process_used=480)
    _fake_torch(monkeypatch, cuda)
    assert runner.release_gpu_memory(0.85, after_error=False) is False

    cuda.reserved = 900
    assert runner.release_gpu_memory(0.85, after_error=False) is True
    assert cuda.empty_cache_calls == 1


@pytest.mark.parametrize("failure", ["sport_missing", "detector_not_implemented"])
def test_permanent_failure_before_inference_keeps_gpu_cache(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failure: str
) -> None:
    cuda = FakeCuda(reserved=100)
    _fake_torch(monkeypatch, cuda)
    worker = build_worker(tmp_path, FakeQueue(status="queued"), FakeStorage(), FakeBackend())
    if failure == "sport_missing":
        worker.build_context = _missing_sport
    else:
        worker.load_detector = lambda _sport: NotImplementedDetector("cpu", tmp_path)

    for _ in range(3):
        assert worker.process_next()

    assert worker.metrics.failed == 3
    assert cuda.empty_cache_calls == 0  # tidak ada kerja GPU, cache hangat dibiarkan


def test_metrics_server_binds_loopback_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import Settings
    from app.modules.jobs import metrics as metrics_module

    configs: list = []

    class FakeServer:
        def __init__(self, config: object) -> None:
            configs.append(config)

        def run(self) -> None:
            return None

    monkeypatch.setattr(metrics_module.uvicorn, "Server", FakeServer)
    monkeypatch.delenv("METRICS_HOST", raising=False)

    metrics_module.start_metrics_server(runner.Metrics(), FakeQueue())[1].join(timeout=1)
    metrics_module.start_metrics_server(runner.Metrics(), FakeQueue(), host="0.0.0.0")[1].join(
        timeout=1
    )

    assert [config.host for config in configs] == ["127.0.0.1", "0.0.0.0"]
    assert Settings(_env_file=None).metrics_host == "127.0.0.1"

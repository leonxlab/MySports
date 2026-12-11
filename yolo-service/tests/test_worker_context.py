"""B6: worker tidak boleh menebak cabang olahraga atau menjalankan detektor yang belum siap."""

from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import app.worker as worker_module
from app.core.detector import SegmentContext, SportDetector, segment_processing_sports
from app.core.errors import DetectorNotImplemented, SessionSportMissing, SportNotSupported
from app.main import app


class FakeQuery:
    def __init__(self, row: dict) -> None:
        self.row = row

    def select(self, _columns: str) -> "FakeQuery":
        return self

    def eq(self, _column: str, _value: str) -> "FakeQuery":
        return self

    def single(self) -> "FakeQuery":
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=self.row)


class FakeSupabase:
    def __init__(self, tables: dict[str, dict]) -> None:
        self.tables = tables

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.tables[name])


def _segment() -> dict:
    return {"id": str(uuid4()), "session_id": str(uuid4()), "device_id": str(uuid4())}


def _use_tables(monkeypatch: pytest.MonkeyPatch, session: dict, match: dict | None = None) -> None:
    tables = {"device_sessions": session, "session_devices": {"role": "camera_home"}}
    if match is not None:
        tables["matches"] = match
    monkeypatch.setattr(worker_module, "get_supabase", lambda: FakeSupabase(tables))


def test_build_context_rejects_session_without_sport(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_tables(monkeypatch, {"match_id": None, "sport": None})

    with pytest.raises(SessionSportMissing) as error:
        worker_module.build_context(_segment())

    assert error.value.code == "SESSION_SPORT_MISSING"


def test_build_context_uses_session_sport_without_match(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_tables(monkeypatch, {"match_id": None, "sport": "futsal"})

    context = worker_module.build_context(_segment())

    assert context.sport == "futsal"
    assert context.camera == "home"


def test_build_context_prefers_match_sport(monkeypatch: pytest.MonkeyPatch) -> None:
    match_id = str(uuid4())
    _use_tables(monkeypatch, {"match_id": match_id, "sport": "futsal"}, {"sport": "padel"})

    context = worker_module.build_context(_segment())

    assert context.sport == "padel"
    assert str(context.match_id) == match_id


class LoadCountingDetector(SportDetector):
    sport = "futsal"
    loads = 0

    def load(self) -> None:
        type(self).loads += 1

    def process(self, video_path: Path, ctx: SegmentContext) -> list:
        return []


class LiveOnlyDetector(LoadCountingDetector):
    sport = "tennis"
    segment_processing_implemented = False


def test_detector_loader_rejects_unimplemented_and_unknown_sports(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    LoadCountingDetector.loads = 0
    LiveOnlyDetector.loads = 0
    monkeypatch.setattr(
        worker_module,
        "registry",
        lambda: {"futsal": LoadCountingDetector, "tennis": LiveOnlyDetector},
    )
    load_detector = worker_module.make_detector_loader("cpu", tmp_path)

    with pytest.raises(DetectorNotImplemented):
        load_detector("tennis")
    assert LiveOnlyDetector.loads == 0  # bobot tidak dimuat untuk segmen yang pasti gagal

    with pytest.raises(SportNotSupported):
        load_detector("curling")

    first = load_detector("futsal")
    assert load_detector("futsal") is first
    assert LoadCountingDetector.loads == 1


def test_detectors_endpoint_reports_segment_processing_support() -> None:
    body = TestClient(app).get("/detectors").json()

    assert "tennis" in body["sports"]
    assert "tennis" in body["liveDetection"]
    assert "tennis" not in body["segmentProcessing"]
    assert body["segmentProcessing"] == segment_processing_sports()
    assert set(body["segmentProcessing"]) == {"badminton", "basketball", "futsal", "padel"}

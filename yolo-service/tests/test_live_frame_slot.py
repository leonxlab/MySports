"""B10: kamera live selalu menginferensi frame terbaru, frame basi dibuang."""

import asyncio
import threading
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.live as live
from app.live import LatestFrameSlot


def test_slot_keeps_only_latest_frame_and_counts_drops() -> None:
    async def scenario() -> None:
        slot = LatestFrameSlot()
        slot.put(b"1", received_at=1.0)
        slot.put(b"2", received_at=2.0)
        slot.put(b"3", received_at=3.0)

        frame = await slot.get()
        assert frame is not None
        assert (frame.data, frame.received_at) == (b"3", 3.0)
        assert slot.received == 3
        assert slot.dropped == 2

    asyncio.run(scenario())


def test_slot_get_waits_for_next_frame_and_returns_none_after_close() -> None:
    async def scenario() -> None:
        slot = LatestFrameSlot()
        waiter = asyncio.create_task(slot.get())
        await asyncio.sleep(0)
        assert not waiter.done()

        slot.put(b"fresh")
        frame = await asyncio.wait_for(waiter, timeout=1)
        assert frame is not None and frame.data == b"fresh"
        assert slot.dropped == 0

        closing_waiter = asyncio.create_task(slot.get())
        await asyncio.sleep(0)
        slot.close()
        assert await asyncio.wait_for(closing_waiter, timeout=1) is None

        slot.put(b"late")  # setelah ditutup, frame diabaikan
        assert await slot.get() is None

    asyncio.run(scenario())


def test_slow_consumer_always_processes_newest_frame() -> None:
    async def scenario() -> tuple[list[bytes], LatestFrameSlot]:
        slot = LatestFrameSlot()
        processed: list[bytes] = []
        newest_done = asyncio.Event()

        async def consumer() -> None:
            while (frame := await slot.get()) is not None:
                processed.append(frame.data)
                if frame.data == b"19":
                    newest_done.set()
                await asyncio.sleep(0.05)  # inferensi lambat

        task = asyncio.create_task(consumer())
        for index in range(20):  # kamera mengirim jauh lebih cepat dari inferensi
            slot.put(str(index).encode())
            await asyncio.sleep(0)
        await asyncio.wait_for(newest_done.wait(), timeout=5)
        slot.close()
        await asyncio.wait_for(task, timeout=5)
        return processed, slot

    processed, slot = asyncio.run(scenario())

    assert processed[-1] == b"19"
    assert len(processed) < 20
    assert slot.received == 20
    assert slot.dropped == 20 - len(processed)
    # urutan tetap maju; tidak pernah kembali ke frame yang lebih tua
    order = [int(item) for item in processed]
    assert order == sorted(order)


class BlockingModel:
    """Model palsu: frame pertama ditahan sampai test mengizinkan."""

    def __init__(self) -> None:
        self.started = threading.Event()
        self.release = threading.Event()
        self.widths: list[int] = []

    def predict(self, frame, **_kwargs):
        self.widths.append(frame.shape[1])
        if len(self.widths) == 1:
            self.started.set()
            assert self.release.wait(timeout=5)
        return [SimpleNamespace(names={32: "sports ball"}, boxes=[])]


def _jpeg(width: int) -> bytes:
    ok, encoded = cv2.imencode(".jpg", np.zeros((40, width, 3), dtype=np.uint8))
    assert ok
    return encoded.tobytes()


def test_websocket_skips_stale_frames_while_inference_is_busy(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    all_received = threading.Event()

    class ObservedSlot(LatestFrameSlot):
        def put(self, data: bytes, received_at: float | None = None) -> None:
            super().put(data, received_at)
            if self.received == 4:
                all_received.set()

    monkeypatch.setattr(live, "LatestFrameSlot", ObservedSlot)
    model = BlockingModel()
    detector = SimpleNamespace(model=model, ball_class=32)
    monkeypatch.setattr(live, "_get_detector", lambda _sport: detector)
    monkeypatch.setattr(live, "registry", lambda: {"basketball": object})
    monkeypatch.setattr(live.settings, "live_demo_enabled", True)
    app = FastAPI()
    app.include_router(live.router)

    with TestClient(app) as client:
        with client.websocket_connect("/live/basketball/654321?role=coach") as coach:
            assert coach.receive_json()["type"] == "connected"
            with client.websocket_connect("/live/basketball/654321?role=camera") as camera:
                assert camera.receive_json()["type"] == "connected"
                assert camera.receive_json()["type"] == "ready"

                camera.send_bytes(_jpeg(100))
                assert model.started.wait(timeout=5)
                for width in (110, 120, 130):  # dikirim saat inferensi frame pertama sibuk
                    camera.send_bytes(_jpeg(width))
                assert all_received.wait(timeout=5)  # task penerima sudah mengisi slot
                model.release.set()

                # antrean keluar juga "terbaru menang", jadi kumpulkan sampai hasil frame terakhir
                results = [camera.receive_json()]
                while results[-1]["frameSize"]["width"] != 130:
                    results.append(camera.receive_json())

    newest = results[-1]
    assert all(result["type"] == "inference" for result in results)
    assert newest["droppedFrames"] == 2  # kumulatif per koneksi
    assert newest["frameAgeMs"] >= 0
    assert model.widths == [100, 130]  # frame 110 dan 120 tidak pernah diinferensi


def test_model_load_error_is_generic_for_client(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken_loader(_sport: str):
        raise RuntimeError("CUDA out of memory at C:/secret/path/model.pt")

    monkeypatch.setattr(live, "_get_detector", broken_loader)
    monkeypatch.setattr(live, "registry", lambda: {"basketball": object})
    monkeypatch.setattr(live.settings, "live_demo_enabled", True)
    app = FastAPI()
    app.include_router(live.router)

    with TestClient(app) as client:
        with client.websocket_connect("/live/basketball/111111?role=coach") as coach:
            assert coach.receive_json()["type"] == "connected"
            with client.websocket_connect("/live/basketball/111111?role=camera") as camera:
                assert camera.receive_json()["type"] == "connected"
                error = camera.receive_json()

    assert error["type"] == "error"
    assert "CUDA" not in error["message"]
    assert "secret" not in error["message"]

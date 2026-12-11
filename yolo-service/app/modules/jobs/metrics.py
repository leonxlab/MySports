"""HTTP metrics endpoint hosted by the worker process."""

from threading import Thread

import uvicorn
from fastapi import FastAPI

from app.modules.jobs.runner import Metrics, Queue


def create_metrics_app(metrics: Metrics, queue: Queue) -> FastAPI:
    app = FastAPI(title="Peluit worker metrics")

    @app.get("/metrics")
    def metrics_snapshot():
        return metrics.snapshot(queue.queue_depth())

    return app


def start_metrics_server(
    metrics: Metrics,
    queue: Queue,
    port: int = 8001,
    host: str = "127.0.0.1",
) -> tuple[uvicorn.Server, Thread]:
    # Bawaan loopback: /metrics memperlihatkan kedalaman antrean dan failed_by_code.
    # docker-compose men-set METRICS_HOST=0.0.0.0 karena port publish-nya sudah 127.0.0.1.
    server = uvicorn.Server(
        uvicorn.Config(
            create_metrics_app(metrics, queue),
            host=host,
            port=port,
            log_level="warning",
        )
    )
    thread = Thread(target=server.run, name="worker-metrics", daemon=True)
    thread.start()
    return server, thread

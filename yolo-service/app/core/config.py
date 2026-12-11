from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    supabase_url: str = "http://127.0.0.1:54321"
    supabase_service_role_key: str = ""
    backend_url: str = "http://localhost:3001"
    yolo_service_key: str = ""
    live_demo_enabled: bool = False
    # Bind host endpoint /metrics worker. Bawaan loopback; 0.0.0.0 hanya di dalam container
    # yang port publish-nya sudah dibatasi ke 127.0.0.1 (docker-compose.yml).
    metrics_host: str = "127.0.0.1"

    segment_bucket: str = "segments"
    models_bucket: str = "models"
    models_dir: Path = Path("./models")
    tmp_dir: Path = Path("./tmp")
    badminton_yolo_dir: Path | None = None

    device: str = "auto"  # cuda | cpu | auto
    poll_interval_seconds: float = 2.0
    max_attempts: int = 3
    # Worker hanya mengosongkan cache CUDA bila VRAM terpakai di device (semua proses, termasuk
    # api demo live yang berbagi GPU) melewati fraksi ini dari total VRAM, atau setelah segmen
    # gagal saat inferensi. 0 < nilai <= 1.
    gpu_memory_release_fraction: float = Field(default=0.85, gt=0, le=1)


settings = Settings()

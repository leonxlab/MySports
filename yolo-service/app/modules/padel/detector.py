import logging
from pathlib import Path

from app.core.detector import SegmentContext, SportDetector, register
from app.core.events import BallLanded, BallLandedPayload, DetectionEvent, make_event_id
from app.modules.calibration.points import CourtMapper, parse_calibration
from app.modules.padel.bounce import (
    TrackPoint,
    classify_landing,
    find_bounce_candidates,
    is_floor_bounce,
)

log = logging.getLogger(__name__)

# Bobot fine-tune padel dicari dulu. Bila belum ada, pakai YOLO COCO yang mengenal "sports ball".
# Keduanya harus YOLO26 (head end-to-end, tanpa NMS): mode NMS membuat ultralytics mengimpor
# torchvision, dan ekstensi C torchvision bisa diblokir Windows Application Control.
CUSTOM_WEIGHTS = "padel.pt"
FALLBACK_WEIGHTS = "yolo26n.pt"
BALL_CLASSES = {"sports ball", "ball", "padel ball"}  # nama persis; "baseball bat" tidak ikut
BALL_CONF = 0.15  # bola kecil dan cepat, ambang rendah lalu disaring oleh aturan pantulan
BALL_IMGSZ = 1280  # resolusi inferensi; 640 melewatkan bola di ujung jauh lapangan


@register
class PadelDetector(SportDetector):
    """Bola mendarat di dalam atau di luar garis (usulan, belum diputuskan). Padel tunggal dianggap sama dengan ganda.

    Event yang dihasilkan: `ball_landed` (lihat contracts/detection-event.schema.json).

    YOLO hanya melacak bola per frame. Pantulan, lantai atau dinding, dan dalam atau luar diputuskan
    di `bounce.py` (tanpa torch) memakai kalibrasi lapangan dari Coach.
    """

    sport = "padel"

    def load(self) -> None:
        from ultralytics import YOLO  # lazy: test ringan tidak butuh torch

        custom = self.models_dir / CUSTOM_WEIGHTS
        if custom.exists():
            weights = str(custom)
        else:
            # Disimpan di models_dir (di-gitignore); ultralytics mengunduhnya otomatis bila belum ada.
            weights = str(self.models_dir / FALLBACK_WEIGHTS)
            log.warning(
                "padel: %s tidak ada, memakai %s (COCO, akurasi bola rendah)", custom, weights
            )
        self.model = YOLO(weights)
        self.model.to(self.device)
        self.ball_ids = [i for i, n in self.model.names.items() if str(n).lower() in BALL_CLASSES]
        if not self.ball_ids:
            raise RuntimeError(
                f"padel: bobot {weights} tidak punya kelas bola {sorted(BALL_CLASSES)}"
            )
        self.ball_class = self.ball_ids[0]  # dibaca app/live.py untuk stream langsung
        log.info("padel: bobot %s, kelas bola %s", weights, self.ball_ids)

    def track_ball(
        self, video_path: Path, start_offset_ms: int
    ) -> tuple[list[TrackPoint], tuple[int, int]]:
        """Satu titik bola (keyakinan tertinggi) per frame. Mengembalikan lintasan dan ukuran frame."""
        import cv2

        # Frame dibaca sendiri lalu dikirim sebagai array, bukan path video: sumber video membuat
        # ultralytics mengimpor torchvision, yang ekstensi C-nya bisa diblokir Windows Application
        # Control. Untuk input array, ultralytics memakai NMS bawaan torch.
        cap = cv2.VideoCapture(str(video_path))
        track: list[TrackPoint] = []
        try:
            fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
            size = (int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))
            frame_idx = -1
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                frame_idx += 1
                result = self.model.predict(
                    frame,
                    classes=self.ball_ids,
                    conf=BALL_CONF,
                    imgsz=BALL_IMGSZ,
                    nms=False,
                    verbose=False,
                )[0]
                if result.boxes is None or len(result.boxes) == 0:
                    continue
                best = int(result.boxes.conf.argmax())
                x1, y1, x2, y2 = result.boxes.xyxy[best].tolist()
                track.append(
                    TrackPoint(
                        t_ms=start_offset_ms + int(frame_idx * 1000 / fps),
                        x=(x1 + x2) / 2,
                        y=(y1 + y2) / 2,
                        confidence=float(result.boxes.conf[best]),
                    )
                )
        finally:
            cap.release()
        return track, size

    def process(self, video_path: Path, ctx: SegmentContext) -> list[DetectionEvent]:
        if not ctx.calibration:
            log.warning("padel: segmen %s tanpa kalibrasi, tidak ada event", ctx.segment_id)
            return []
        mapper = CourtMapper.from_calibration(parse_calibration(ctx.calibration), ctx.camera)

        track, frame_size = self.track_ball(video_path, ctx.start_offset_ms)
        return self.events_from_track(track, frame_size, mapper, ctx)

    def events_from_track(
        self,
        track: list[TrackPoint],
        frame_size: tuple[int, int],
        mapper: CourtMapper,
        ctx: SegmentContext,
    ) -> list[DetectionEvent]:
        """Lintasan -> event. Dipisah dari YOLO supaya bisa diuji tanpa video."""
        geo = mapper.geometry
        events: list[DetectionEvent] = []
        for cand in find_bounce_candidates(track):
            landing = classify_landing(cand, mapper, frame_size)
            if not is_floor_bounce(cand, landing.court_xy, (geo.width_m, geo.length_m)):
                continue
            events.append(
                BallLanded(
                    event_id=make_event_id(
                        ctx.segment_id, "ball_landed", landing.t_ms, len(events)
                    ),
                    session_id=ctx.session_id,
                    match_id=ctx.match_id,
                    segment_id=ctx.segment_id,
                    camera=ctx.camera,
                    sport="padel",
                    timestamp_ms=landing.t_ms,
                    confidence=landing.confidence,
                    payload=BallLandedPayload(in_bounds=landing.in_bounds, side=landing.side),
                )
            )
        return events

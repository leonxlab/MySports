import logging
from pathlib import Path

from app.core.detector import SegmentContext, SportDetector, register
from app.core.events import BallLanded, BallLandedPayload, DetectionEvent, make_event_id
from app.modules.badminton.landing import TrackPoint, classify_landing, find_landings
from app.modules.badminton.motion import MotionShuttleTracker
from app.modules.calibration.points import CourtMapper, parse_calibration

log = logging.getLogger(__name__)

# Bobot fine-tune badminton (kelas kok) dipakai bila ada. Bila belum ada, pelacak gerak klasik
# (`motion.py`) dipakai: YOLO COCO tidak punya kelas kok dan tidak mengenalinya sama sekali (diuji
# 27 Nov 2026 pada klip sintetis: 0 deteksi di semua kelas). Bobot harus YOLO26 (head end-to-end,
# tanpa NMS): mode NMS membuat ultralytics mengimpor torchvision, dan ekstensi C torchvision bisa
# diblokir Windows Application Control.
CUSTOM_WEIGHTS = "badminton.pt"
SHUTTLE_CLASSES = {"shuttlecock", "shuttle"}  # nama persis kelas di bobot fine-tune
SHUTTLE_CONF = 0.15  # kok kecil dan cepat, ambang rendah lalu disaring oleh aturan mendarat
SHUTTLE_IMGSZ = 1280  # resolusi inferensi; 640 melewatkan kok di ujung jauh lapangan


@register
class BadmintonDetector(SportDetector):
    """Kok jatuh di dalam atau di luar garis.

    Event yang dihasilkan: `ball_landed` (lihat contracts/detection-event.schema.json).

    YOLO (atau pelacak gerak) hanya melacak kok per frame. Mendarat (bergerak lalu diam) dan dalam
    atau luar diputuskan di `landing.py` (tanpa torch) memakai kalibrasi lapangan dari Coach.
    """

    sport = "badminton"
    model = None  # YOLO bila bobot fine-tune ada; None = pelacak gerak

    def load(self) -> None:
        custom = self.models_dir / CUSTOM_WEIGHTS
        if not custom.exists():
            log.warning("badminton: %s tidak ada, memakai pelacak gerak (tanpa model)", custom)
            self.model = None
            self.tracker_name = "gerak (MOG2)"
            return

        from ultralytics import YOLO  # lazy: test ringan tidak butuh torch

        self.model = YOLO(str(custom))
        self.model.to(self.device)
        self.shuttle_ids = [
            i for i, n in self.model.names.items() if str(n).lower() in SHUTTLE_CLASSES
        ]
        if not self.shuttle_ids:
            raise RuntimeError(
                f"badminton: bobot {custom} tidak punya kelas {sorted(SHUTTLE_CLASSES)}"
            )
        self.tracker_name = f"YOLO {custom.name}"
        log.info("badminton: bobot %s, kelas kok %s", custom, self.shuttle_ids)

    def track_shuttle(
        self, video_path: Path, start_offset_ms: int
    ) -> tuple[list[TrackPoint], tuple[int, int]]:
        """Satu titik kok per frame. Mengembalikan lintasan dan ukuran frame."""
        if self.model is None:
            return MotionShuttleTracker().track(video_path, start_offset_ms)

        import cv2

        # Frame dibaca sendiri lalu dikirim sebagai array: sumber berupa path video membuat
        # ultralytics mengimpor torchvision (lihat catatan bobot di atas).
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
                    classes=self.shuttle_ids,
                    conf=SHUTTLE_CONF,
                    imgsz=SHUTTLE_IMGSZ,
                    nms=False,
                    verbose=False,
                )[0]
                if result.boxes is None or len(result.boxes) == 0:
                    continue
                best = int(result.boxes.conf.argmax())
                x1, _, x2, y2 = result.boxes.xyxy[best].tolist()
                track.append(
                    TrackPoint(
                        t_ms=start_offset_ms + int(frame_idx * 1000 / fps),
                        x=(x1 + x2) / 2,
                        y=y2,  # titik sentuh lantai = tepi bawah kotak kok, bukan tengahnya
                        confidence=float(result.boxes.conf[best]),
                    )
                )
        finally:
            cap.release()
        return track, size

    def process(self, video_path: Path, ctx: SegmentContext) -> list[DetectionEvent]:
        if not ctx.calibration:
            log.warning("badminton: segmen %s tanpa kalibrasi, tidak ada event", ctx.segment_id)
            return []
        mapper = CourtMapper.from_calibration(parse_calibration(ctx.calibration), ctx.camera)

        track, frame_size = self.track_shuttle(video_path, ctx.start_offset_ms)
        return self.events_from_track(track, frame_size, mapper, ctx)

    def events_from_track(
        self,
        track: list[TrackPoint],
        frame_size: tuple[int, int],
        mapper: CourtMapper,
        ctx: SegmentContext,
    ) -> list[DetectionEvent]:
        """Lintasan -> event. Dipisah dari YOLO supaya bisa diuji tanpa video."""
        events: list[DetectionEvent] = []
        for cand in find_landings(track):
            landing = classify_landing(cand, mapper, frame_size)
            events.append(
                BallLanded(
                    event_id=make_event_id(
                        ctx.segment_id, "ball_landed", landing.t_ms, len(events)
                    ),
                    session_id=ctx.session_id,
                    match_id=ctx.match_id,
                    segment_id=ctx.segment_id,
                    camera=ctx.camera,
                    sport="badminton",
                    timestamp_ms=landing.t_ms,
                    confidence=landing.confidence,
                    payload=BallLandedPayload(in_bounds=landing.in_bounds, side=landing.side),
                )
            )
        return events

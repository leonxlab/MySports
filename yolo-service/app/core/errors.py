"""Error yang tidak boleh dicoba ulang oleh worker.

Mencoba ulang segmen dengan error ini hanya membuang GPU dan menunda status `failed`:
hasilnya akan selalu sama (detektor belum ada, sesi tanpa cabang olahraga, dst.).
Worker menandai segmen `failed` dengan `code` di bawah, lalu menghapus segmennya dari Storage.
"""


class NonRetryableSegmentError(Exception):
    """Basis error segmen yang langsung gagal permanen (tanpa retry)."""

    code: str = "NON_RETRYABLE_SEGMENT_ERROR"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message

    def queue_error(self) -> str:
        """Teks untuk kolom video_segments.error: kode dulu supaya mudah difilter."""
        return f"{self.code}: {self.message}"


class DetectorNotImplemented(NonRetryableSegmentError):
    """Detektor cabang ini terdaftar (mis. untuk demo live) tetapi belum bisa memproses segmen."""

    code = "DETECTOR_NOT_IMPLEMENTED"


class SessionSportMissing(NonRetryableSegmentError):
    """Sesi tidak punya cabang olahraga (dari match maupun sesi). Jangan ditebak."""

    code = "SESSION_SPORT_MISSING"


class SportNotSupported(NonRetryableSegmentError):
    """Cabang olahraga sesi tidak ada di registry detektor."""

    code = "SPORT_NOT_SUPPORTED"

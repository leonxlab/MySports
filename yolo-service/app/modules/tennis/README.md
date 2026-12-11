# Detektor tennis

Bola mendarat di dalam atau di luar garis (usulan, belum diputuskan).

Status: hanya demo deteksi live (`load()`). `process()` belum ada dan melempar
`DetectorNotImplemented`, sehingga segmen tenis ditandai `failed: DETECTOR_NOT_IMPLEMENTED`
(bukan diam-diam nol event). `/detectors` tidak mencantumkan tenis di `segmentProcessing`.

Event: `ball_landed`. AI hanya mengusulkan kejadian, Coach mengonfirmasi lewat controller, aturan poin ada di backend.

## Titik awal (belum diuji, cek lisensi sebelum dipakai)

- rishn/adobe-gensolve-finale (YOLO dan keypoint lapangan, kualitas skor belum teruji)
- Oushesh/tennis-count (catatan langkah, bukan kode jadi)

## Checklist

- [ ] Cek lisensi repo dan dataset, catat di sini
- [ ] Bobot di bucket `models`, versi dicatat di `models/VERSIONS.md`
- [ ] `process()` menghasilkan event sesuai kontrak, lalu hapus `segment_processing_implemented = False`
- [ ] Test dengan klip di `tests/fixtures/`
- [ ] Benchmark FPS dan memori GPU di `docs/benchmarks.md`

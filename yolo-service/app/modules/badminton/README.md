# Detektor badminton

Kok jatuh di dalam atau di luar garis.

Event: `ball_landed`. AI hanya mengusulkan kejadian, Coach mengonfirmasi lewat controller, aturan poin ada di backend.

## Titik awal (belum diuji, cek lisensi sebelum dipakai)

- jiazimo0308/Yolo-and-TrackNet-Badminton-Analysis (pemain, kok dengan TrackNet+YOLO, kalibrasi 4 sudut; lisensi tidak terlihat)
- TrackNet arXiv 1907.03698 (pelacak bola kecil dan cepat)

## Checklist

- [ ] Cek lisensi repo dan dataset, catat di sini
- [ ] Bobot di bucket `models`, versi dicatat di `models/VERSIONS.md`
- [x] `process()` menghasilkan event sesuai kontrak (lintasan -> `landing.py` -> `ball_landed`)
- [ ] Test dengan klip di `tests/fixtures/`
- [ ] Benchmark FPS dan memori GPU di `docs/benchmarks.md`

## Cara kerja

1. Pelacak kok per frame:
   - `models/badminton.pt` (YOLO26 fine-tune, kelas `shuttlecock`) bila ada.
   - Bila belum ada: `motion.py`, pelacak gerak klasik (MOG2). YOLO COCO tidak punya kelas kok dan
     tidak mengenalinya sama sekali (diuji 27 Nov 2026: 0 deteksi di semua kelas), jadi tidak dipakai
     sebagai fallback. Latar dipelajari lambat supaya kok yang diam di lantai tetap terlihat. Titik
     sentuh = tepi bawah piksel TERANG saja, karena gumpalan latar depan ikut mencakup bayangan kok.
2. `landing.py` (tanpa torch): kok tidak memantul, jadi mendarat = transisi BERGERAK -> DIAM
   (>= 300 ms dalam radius 4 piksel). Tidak terpengaruh perspektif kamera.
3. Dalam atau luar mengikuti layout kalibrasi: Coach menandai sudut garis tunggal untuk `singles` dan
   sudut luar ganda untuk `doubles`. Menyentuh garis = masuk (toleransi 5 cm).

## Uji

- Unit: `pytest tests/test_badminton_landing.py` (lintasan sintetis, tanpa video dan GPU).
- Ujung ke ujung dengan klip sintetis (fisika kok: hambatan horizontal eksponensial, jatuh di
  kecepatan terminal ~5 m/s):

  ```bash
  python -m scripts.make_synthetic_badminton
  python -m scripts.run_detector badminton tmp/badminton_synthetic.mp4 \
      --calibration tmp/badminton_synthetic.calibration.json
  ```

  27 Nov 2026, pelacak gerak: 5/5 benar (2 masuk, 1 di garis = masuk, 2 keluar), 0 event palsu,
  posisi akurat ~1 cm, klip 13 detik diproses 3 detik. Kok gambar jauh lebih mudah dari kok asli,
  jadi angka ini BUKAN benchmark dan tidak dicatat di `docs/benchmarks.md`.

## Web demo

```bash
python -m demo.badminton.server        # buka http://127.0.0.1:8011
```

Klip contoh atau unggah klip (pilih tunggal/ganda, klik 4 sudut). Hasil: lintasan dan titik kok
mendarat di atas video, peta lapangan, timeline, usulan poin (masuk di sisi X = poin lawan X, keluar
di sisi X = poin X), dan papan skor rally point (21/15/11, selisih 2, batas 30/21/15, indikator servis).
Skor memakai port `backend/src/modules/scoring/rules/badminton.ts`; di aplikasi asli skor dihitung
backend. Tanpa auth: jangan dibuka ke jaringan.

## Batasan yang diketahui

- Pelacak gerak butuh kamera diam. Sepatu putih atau garis yang bergetar bisa jadi kandidat palsu.
- Kok yang ditangkap tangan pemain lalu dipegang diam >= 300 ms (sebelum servis) terbaca sebagai
  mendarat di posisi tangan. Coach bisa mengabaikan usulan itu.
- `min_move_speed`, `still_radius_px`, `min_still_ms`, dan pengaturan `MotionSettings` belum diuji
  pada rekaman nyata.

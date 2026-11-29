# Detektor badminton

Kok jatuh di dalam atau di luar garis.

Event: `ball_landed`. AI hanya mengusulkan kejadian, Coach mengonfirmasi lewat controller, aturan poin ada di backend.

## Model lokal

- Source lokal berada di `yolo-service/vendor/Yolo-and-TrackNet-Badminton-Analysis-main/`.
- Worker memakai `Track_Model/yolo11/best.pt` melalui Ultralytics; checkpoint tidak masuk Git (aturan `.gitignore`).
- Docker Compose memasang folder bobot secara read-only. Untuk worker di luar Compose, set `BADMINTON_YOLO_DIR` ke folder `Track_Model/yolo11`.
- Pemilik workspace menyatakan memiliki izin untuk memakai salinan lokal. File lisensi upstream belum disertakan; pastikan syarat redistribusi sebelum mempublikasikan atau membagikan image berisi bobot.
- Jalur TrackNet di source tersedia, tetapi implementasi service saat ini memakai checkpoint YOLO11.

## Alur dan batasan

- Kamera menyimpan kalibrasi sisi sendiri setelah consent; backend menggabungkan kalibrasi home/away dan mengunci layout yang dipilih pertama.
- YOLO mendeteksi kelas bernama `shuttle`, `shuttlecock`, atau `ball`. Bila checkpoint tidak memiliki kelas tersebut, `load()` gagal dengan daftar kelas yang ditemukan.
- Landing masih heuristik: lintasan harus bergerak setidaknya 0.75 m, lalu empat deteksi berurutan menetap dalam radius 0.18 m selama minimal 180 ms. Coach wajib mengonfirmasi event sebelum skor berubah.
- Atribusi `side` menganggap kamera `home`/`away` berada di baseline sisi tersebut; setengah dekat/jauh dari homografi dipetakan ke tim itu. Coach tetap harus meninjau dan mengoreksi bila kamera dipasang dari samping.
- Ambang heuristik belum divalidasi terhadap klip badminton berlabel. Nilai ini sementara dan perlu dikalibrasi dari pertandingan.

## Checklist

- [x] Integrasi lokal checkpoint YOLO11 tanpa mengambil ulang dari GitHub
- [x] `process()` menghasilkan usulan `ball_landed` deterministik dari lintasan yang menetap
- [x] Test logika landing dan event sintetis
- [ ] Verifikasi nama kelas dan inferensi checkpoint pada GPU
- [ ] Uji klip berlabel, ukur precision/recall landing dan kesalahan in/out
- [ ] Catat benchmark FPS dan memori GPU di `docs/benchmarks.md`
- [x] Fallback pelacak gerak (`motion.py`) + landing berbasis piksel (`landing.py`) bila model YOLO lokal tidak ada
- [ ] Test dengan klip di `tests/fixtures/`

## Cara kerja

Dua jalur, dipilih saat `load()`:

1. **Model YOLO11 lokal ada** (lihat "Model lokal"): `process()` memakai `landings.py`, lintasan dalam
   meter dari homografi (jalur di atas).
2. **Model tidak ada**: `motion.py`, pelacak gerak klasik (MOG2). YOLO COCO tidak punya kelas kok dan
   tidak mengenalinya sama sekali (diuji 27 Nov 2026: 0 deteksi di semua kelas), jadi tidak dipakai
   sebagai fallback. Latar dipelajari lambat supaya kok yang diam di lantai tetap terlihat. Titik
   sentuh = tepi bawah piksel TERANG saja, karena gumpalan latar depan ikut mencakup bayangan kok.
   `landing.py` (tanpa torch): kok tidak memantul, jadi mendarat = transisi BERGERAK -> DIAM
   (>= 300 ms dalam radius 4 piksel). Tidak terpengaruh perspektif kamera.

Dalam atau luar mengikuti layout kalibrasi: Coach menandai sudut garis tunggal untuk `singles` dan
sudut luar ganda untuk `doubles`. Menyentuh garis = masuk (toleransi 5 cm di jalur 2).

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
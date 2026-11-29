# Detektor padel

Bola mendarat di dalam atau di luar garis (usulan, belum diputuskan). Padel tunggal dianggap sama dengan ganda.

Event: `ball_landed`. AI hanya mengusulkan kejadian, Coach mengonfirmasi lewat controller, aturan poin ada di backend.

## Titik awal (belum diuji, cek lisensi sebelum dipakai)

- andresgilvicente/padel-ai-system (pelacak bola non-YOLO, YOLOv8-Pose, deteksi pantulan; proyek kuliah, lisensi tidak terlihat)

## Checklist

- [ ] Cek lisensi repo dan dataset, catat di sini
- [ ] Bobot di bucket `models`, versi dicatat di `models/VERSIONS.md`
- [x] `process()` menghasilkan event sesuai kontrak (lintasan YOLO -> `bounce.py` -> `ball_landed`)
- [ ] Test dengan klip di `tests/fixtures/`
- [ ] Benchmark FPS dan memori GPU di `docs/benchmarks.md`

## Cara kerja

1. `detector.py` membaca frame dengan OpenCV dan melacak bola per frame dengan YOLO di resolusi 1280
   (`models/padel.pt`, atau `models/yolo26n.pt` COCO kelas "sports ball" bila belum ada, diunduh otomatis).
2. `bounce.py` (tanpa torch):
   - `find_bounce_candidates`: titik kontak = kecepatan vertikal di layar melonjak ke arah atas.
     Bukan maksimum lokal y piksel, karena perspektif kamera: bola yang mendekati kamera tidak naik lagi
     di layar sesudah pantul, bola yang menjauh tidak terlihat jatuh sebelum pantul.
   - `is_floor_bounce`: dinding kaca hanya bila dekat tepi (0.5 m) DAN arah x piksel berbalik.
   - `classify_landing`: dalam atau luar dan sisi lapangan lewat kalibrasi Coach.
3. Tanpa kalibrasi Coach, segmen tidak menghasilkan event.

### Kenapa YOLO26 dan frame dibaca sendiri

Mode NMS biasa dan sumber berupa path video membuat ultralytics mengimpor `torchvision`. Di Windows
dengan Application Control (Smart App Control) aktif, ekstensi C torchvision (`_C.pyd`) diblokir dan
deteksi gagal dengan `operator torchvision::nms does not exist`. YOLO26 dengan `nms=False` (head
end-to-end) dan input frame berupa array tidak menyentuh torchvision sama sekali. Bobot fine-tune
`padel.pt` juga harus dilatih dari YOLO26.

## Uji

- Unit: `pytest tests/test_padel_bounce.py` (lintasan sintetis, tanpa video dan GPU).
- Ujung ke ujung dengan klip sintetis (lapangan gambar, kunci jawaban diketahui):

  ```bash
  python -m scripts.make_synthetic_padel
  python -m scripts.run_detector padel tmp/padel_synthetic.mp4 --calibration tmp/padel_synthetic.calibration.json
  ```

  27 Nov 2026, RTX 4050 Laptop, `yolo26n.pt`: 5/5 pantulan benar (3 lantai dalam, 1 luar, 1 dinding
  diabaikan), 0 event palsu, klip 7 detik diproses 4 detik. Bola gambar jauh lebih mudah dari bola asli,
  jadi angka ini BUKAN benchmark dan tidak dicatat di `docs/benchmarks.md`.

## Batasan yang diketahui

- Pukulan raket dari bola yang sedang jatuh juga terlihat sebagai kontak. Yang terjadi < 300 ms sesudah
  pantulan lantai dibuang, tetapi voli (dipukul sebelum memantul) masih bisa lolos sebagai event palsu.
  Satu kamera tidak tahu tinggi bola, jadi pemisahnya butuh pose pemain atau kamera kedua.
- `NEAR_WALL_M`, `MIN_DX_PX`, `min_kink`, dan `BALL_CONF` belum diuji pada rekaman nyata.

## Web demo

Halaman lokal untuk mencoba detektor tanpa backend dan Supabase (bukan bagian layanan produksi):

```bash
python -m demo.padel.server        # buka http://127.0.0.1:8010
```

- "Pakai klip contoh": klip sintetis dengan sudut lapangan sudah ditandai, langsung dianalisis.
- "Unggah klip" (mp4/webm/mov, maks 120 detik): klik 4 sudut lapangan (dekat kiri, dekat kanan,
  jauh kanan, jauh kiri), lalu Analisis.
- Hasil: lintasan bola dan titik pantul di atas video, peta lapangan 10 x 20 m, timeline, dan usulan
  poin yang dikonfirmasi Coach. Papan skor memakai port aturan `backend/src/modules/scoring/rules/
  games-and-sets.ts` (golden point bisa dinyalakan); di aplikasi asli skor tetap dihitung backend.
- Berkas unggahan disimpan di `tmp/padel_demo/` (di-gitignore). Tanpa auth: jangan dibuka ke jaringan.

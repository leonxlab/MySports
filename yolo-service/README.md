# yolo-service

Layanan deteksi. Python + FastAPI + Ultralytics YOLO. Dikembangkan dan diuji di laptop RTX, di-deploy ke GPU hosting sewa dengan Docker image yang sama.

Layanan ini hanya mengambil segmen video dari antrean, mendeteksi **kejadian** (bola masuk ring, bola mendarat di luar garis, menit main), mengirimnya ke backend, lalu menghapus segmen. Skor dihitung backend.

```
app/
  main.py              FastAPI: /health, /gpu, /detectors, WebSocket /live/{sport}/{pin}
  worker.py            python -m app.worker  (loop antrean)
  core/                milik bersama: config, kontrak event, antarmuka detektor, client
  modules/
    basketball/ futsal/ badminton/ tennis/ padel/     satu detektor per cabang
    play_activity/     menit main untuk Level
    anti_cheat/        skor kecurigaan rekaman
    calibration/       titik ring, gawang, garis dari Coach
    jobs/              operasi antrean (claim, download, hapus, tandai)
scripts/
  run_detector.py      uji satu detektor pada satu klip lokal
  download_models.py   unduh bobot dari bucket Supabase `models`
models/                bobot (tidak masuk git) + VERSIONS.md
vendor/                source proyek badminton lokal; output uji tetap lokal dan di-ignore
tests/
```

Checkpoint YOLO badminton disimpan di `vendor/Yolo-and-TrackNet-Badminton-Analysis-main/Track_Model/yolo11/best.pt`
secara lokal (file `.pt` di-ignore Git). Docker Compose mount folder model itu read-only ke worker dan API.
Hak pakai salinan lokal dikonfirmasi pemilik workspace; lisensi upstream perlu didokumentasikan sebelum distribusi.

Worker menyediakan `GET /metrics` di port 8001 dalam proses worker. Di Docker Compose,
`/health`, `/gpu`, dan `/detectors` dilayani API di port 8000, sementara `/metrics` dilayani worker.
Kedua port hanya di-bind ke `127.0.0.1` host.

`GET /detectors` mengembalikan `sports` (semua cabang terdaftar), `liveDetection` (cabang yang
modelnya bisa dimuat untuk demo deteksi live), dan `segmentProcessing` (cabang yang benar-benar
menghasilkan event dari segmen rekaman). Tenis saat ini hanya ada di `liveDetection`.

## Status segmen gagal

Worker mencoba ulang error sementara (jaringan, disk, backend) sampai `MAX_ATTEMPTS`. Error yang
hasilnya pasti sama tidak dicoba ulang: segmen langsung `failed`, file segmen tetap dihapus dari
Storage, dan `/metrics` menghitungnya di `failed_by_code`. Kolom `video_segments.error` diawali kode:

| Kode | Arti |
| --- | --- |
| `DETECTOR_NOT_IMPLEMENTED` | Detektor cabang ini belum bisa memproses segmen (mis. tenis) |
| `SESSION_SPORT_MISSING` | Match maupun `device_sessions.sport` kosong; worker tidak menebak cabang |
| `SPORT_NOT_SUPPORTED` | Cabang tidak ada di registry detektor |

Cache GPU (`torch.cuda.empty_cache`) hanya dikosongkan bila VRAM terpakai di device melewati
`GPU_MEMORY_RELEASE_FRACTION` (bawaan 0.85) atau setelah segmen gagal saat inferensi. Pemakaian
diukur seluruh device (`torch.cuda.mem_get_info`), termasuk proses `api` demo live yang berbagi
GPU yang sama di docker-compose. Gagal permanen sebelum download (kode di atas) tidak
mengosongkan cache.

`/metrics` worker bawaannya hanya mendengar di `127.0.0.1` (`METRICS_HOST`). docker-compose
men-set `METRICS_HOST=0.0.0.0` di dalam container karena port publish-nya sudah `127.0.0.1:8001`.

## Mengekspos API (Cloudflare Tunnel)

`docker-compose.yml` sengaja mem-bind API ke `127.0.0.1:8000`, jadi tidak terbuka di LAN/internet.
Alur produksi tidak butuh port masuk: worker YOLO hanya memanggil backend keluar
(`POST /api/v1/devices/events`). Bila API ini perlu dijangkau dari luar (mis. developer memeriksa
`/health` atau `/gpu` dari jauh, atau demo live setelah tiket WS Fase 2 ada), pakai Cloudflare
Tunnel yang berjalan di host yang sama, bukan membuka port:

```bash
cloudflared tunnel login
cloudflared tunnel create peluit-yolo
cloudflared tunnel route dns peluit-yolo yolo.example.com
cloudflared tunnel run --url http://127.0.0.1:8000 peluit-yolo
```

API ini **tidak** memeriksa `x-service-key` (header itu hanya dikirim keluar ke backend);
`/health`, `/gpu`, `/detectors`, dan WebSocket `/live` tidak punya auth sendiri. Jadi Cloudflare
Access (service token atau login) pada hostname tunnel adalah satu-satunya gerbang: jangan buat
tunnel tanpa Access. Jangan aktifkan `LIVE_DEMO_ENABLED` pada hostname publik sampai auth tiket WS
bertanda tangan (Fase 2) tersedia.

## Menambah detektor

1. Isi `modules/<cabang>/detector.py`: `load()` memuat bobot, `process()` mengembalikan daftar event sesuai `app/core/events.py`.
2. Daftarkan lewat `@register` (sudah ada di kerangka). Worker tidak perlu diubah.
3. Uji: `python -m scripts.run_detector <cabang> klip.mp4`.
4. Catat bobot di `models/VERSIONS.md`, lisensi repo asal di README modul, dan hasil ukur di `docs/benchmarks.md`.

Titik awal tiap cabang (repo referensi dari proposal, belum diuji) ada di README masing-masing modul. Tidak satu pun repo itu menghasilkan skor siap pakai. Semuanya komponen deteksi.

## Test

```bash
pip install -r requirements-dev.txt
ruff check .
pytest -q
```

Test ringan tidak butuh torch atau GPU, karena `ultralytics` baru diimpor di dalam detektor.

## Demo kamera YOLO langsung

Mode demo di homepage development mengirim frame JPEG kamera melalui WebSocket ke
`/live/{sport}/{pin}?role=camera`; Coach bergabung dengan PIN yang sama memakai `role=coach`.
Di development, Controller juga dapat memilih video lokal. Browser memutar video pada kecepatan
normal lalu mengirim frame JPEG satu per satu ke service—bukan mengunggah file utuh. Produksi tidak
menampilkan pemilih video dan memakai kamera langsung. Aliran ini hanya mendeteksi objek—belum
menghasilkan keputusan poin atau menyimpan event pertandingan.

Jalankan service API pada mesin yang dapat dijangkau browser, lalu atur
`NEXT_PUBLIC_YOLO_SERVICE_URL` di frontend ke alamat API tersebut. docker-compose hanya mem-publish
API ke `127.0.0.1:8000`, jadi HP di LAN **tidak** bisa menjangkaunya. Untuk demo dari HP, pilih
salah satu: jalankan uvicorn langsung di mesin development
(`uvicorn app.main:app --host 0.0.0.0 --port 8000`) di jaringan tepercaya, atau buat
`docker-compose.override.yml` lokal (jangan di-commit) yang mem-publish port ke IP LAN tepercaya,
atau pakai Cloudflare Tunnel + Access di atas. Gunakan HTTPS; browser umumnya memblokir kamera pada
origin HTTP non-localhost. Endpoint demo ini ditujukan untuk jaringan development tepercaya, bukan
diekspos publik tanpa autentikasi dan pembatasan koneksi.
Aktifkan endpoint secara eksplisit dengan `LIVE_DEMO_ENABLED=true`; default layanan dan
`.env.example` adalah nonaktif. Saat ini WebSocket hanya dilindungi PIN 6 digit; tiket WS
bertanda tangan menyusul di Fase 2. Pesan error ke klien sengaja generik; detailnya ada di log server.

Setiap koneksi kamera memakai slot "frame terbaru menang": bila inferensi lebih lambat dari laju
kirim, frame lama yang belum diproses dibuang. Payload `inference` menyertakan `droppedFrames`
(kumulatif per koneksi) dan `frameAgeMs` (umur frame sejak diterima server sampai hasil dikirim).

Badminton memakai bobot lokal khusus bila tersedia. Basket, futsal, padel, dan tenis memakai bobot
per cabang di `models/` bila tersedia; selain itu menggunakan model YOLO COCO umum untuk kelas bola.
Model umum bukan model terlatih khusus cabang dan tidak menjamin deteksi bola kecil atau akurasi skor.
Upload video hanya alat uji di development. Homepage production tidak memuat demo atau pemilih video;
endpoint WebSocket demo YOLO juga default nonaktif.

## Kontrak

Event dikirim ke `POST {BACKEND_URL}/api/v1/devices/events` dengan header `x-service-key`. Bentuknya di `../contracts/detection-event.schema.json`. Ubah kontrak lewat PR terpisah (rules.md bagian 5).

Setup lokal: `../docs/setup-local.md`. Deploy ke GPU sewa: `../docs/deploy.md`.

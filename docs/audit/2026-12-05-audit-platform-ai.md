# Audit Repository & Rencana Implementasi — Peluit AI Sports Platform

Tanggal audit: 5 Desember 2026 · Branch: `fix/frontend-core-guest-home-ui` (commit `667909d`)
Status: **dokumen rencana. Belum ada perubahan kode, migrasi, atau deployment.**

---

## 1. Ringkasan eksekutif

Peluit **bukan proyek kosong**. Fondasi yang dibutuhkan untuk real-time scoring sudah ada dan cukup rapi:
match state machine, rules engine skor per cabang (file terpisah per cabang), antrean usulan AI
(`suggested` → dikonfirmasi Coach), pairing device dengan kode sesi, persetujuan rekam, kalibrasi,
upload segmen lewat signed URL, worker YOLO dengan `event_id` deterministik, dan WebSocket lewat
Durable Object. Semua test baseline hijau.

Yang **belum ada** sama sekali: inferensi live 5–10 FPS (alur AI sekarang berbasis segmen 30 detik),
personal scoring (membuat match wajib role `coach`), registry/routing GPU worker, Cloudflare R2,
job scheduler berprioritas, analitik pasca-match, AI Lab, monitoring GPU, dan inferensi on-device.

Ada **7 bug tingkat tinggi** (keamanan OTP, integritas skor, realtime, otorisasi data match,
detektor tennis kosong, endpoint demo YOLO tanpa auth) yang sebaiknya diperbaiki sebelum fitur baru.

Target 50 kamera × 5–10 FPS (250–500 inferensi/detik) **belum bisa diklaim**: belum ada satu pun angka
benchmark di `docs/benchmarks.md`, belum ada bobot model hasil fine-tune (semua cabang jatuh ke
YOLO11n COCO "sports ball"), dan bandwidth ke GPU lokal kemungkinan menjadi batas sebelum GPU-nya.

---

## 2. Baseline yang dijalankan

| Bagian | Perintah | Hasil |
| --- | --- | --- |
| Backend typecheck | `npx tsc --noEmit` | lolos (exit 0) |
| Backend test | `npx vitest run` | **340/340 lolos**, 40 file |
| Frontend typecheck | `npx tsc --noEmit` | lolos (exit 0) |
| yolo-service test | `pytest -q` (venv lokal) | **86/86 lolos** |
| yolo-service lint | `ruff check .` | **tidak jalan**: ruff tidak terpasang di `.venv` |
| Frontend build | `next build` / OpenNext | belum dijalankan di audit ini |
| Migrasi DB | `supabase db reset` | **tidak bisa dijalankan**: Supabase CLI & Docker tidak ada di mesin ini. `MODULES.md` juga mencatat banyak migrasi "belum diuji di DB" |

---

## 3. Arsitektur saat ini (yang benar-benar ada di kode)

```
Browser (Next.js 15 / OpenNext)
   │  HTTP /api/v1/*  +  WS /api/v1/match/:id/live?token=…
   ▼
Cloudflare Worker "peluit-web" (frontend/worker.ts)
   ├── /api/*, /health  → backend Hono (backend/src/worker.ts, shim WorkerRouter ala Fastify)
   ├── halaman lain      → OpenNext
   └── Durable Object RealtimeDurableObject (fan-out WS per kanal match:{id} / devices:{id})
   │
   ▼
Supabase: Postgres (RLS on, tanpa policy → hanya service role), Auth, Storage (media, segments, models)
   ▲
   │  claim_next_segment() RPC, download segmen, POST /api/v1/devices/events (x-service-key)
yolo-service (Python/FastAPI/Ultralytics) — worker antrean + endpoint demo live WS (default off)
```

Catatan penting:
- **Dokumen usang**: `README.md` dan `rules.md` masih menyebut Fastify/Heroku/Vercel. Kenyataannya backend
  sudah Hono dan berjalan di dalam Worker yang sama dengan frontend (`frontend/worker.ts`). `fastify`
  hanya tersisa di devDependencies untuk test. `backend/src/server.ts` (mode Node lokal) tidak punya
  realtime (WS mengembalikan 501).
- **Alur AI sekarang = near-real-time, bukan live**: kamera merekam segmen 30 detik
  (`CameraScreen.tsx` `SEGMENT_MS = 30_000`) → upload → antrean → worker → event `suggested`.
  Latensi minimal ≈ 30 detik + upload + antrean + proses.
- **Kebijakan privasi saat ini** (`rules.md` §9): video hanya ada selama deteksi lalu dihapus.
  Analitik pasca-match **bertentangan** dengan kebijakan ini dan butuh keputusan (lihat §9 dokumen ini).

### Skema database yang relevan (32 migrasi, semua tabel RLS aktif)

| Domain | Tabel | Catatan |
| --- | --- | --- |
| Identitas | `profiles`, `user_roles` (enum `user/coach/owner/admin`), `profile_*`, `auth_otp_codes`, `profile_verification_requests` | |
| Open Play | `open_plays`, `open_play_participants` + RPC atomik `open_play_join/leave/confirm` | belum ada kode undangan / visibilitas |
| Bracket | `brackets`, `bracket_rounds`, `bracket_matches (home_players[], away_players[])`, `bracket_resting` | |
| Match | `matches (sport, settings, runtime, status, bracket_match_id, created_by)` | belum ada konteks personal/open play, visibilitas, mode AI |
| Scoring | `score_events (source ai/manual, status suggested/confirmed/corrected/voided, event_key unik)`, `fouls`, `player_match_stats` | `event_key` hanya untuk AI; input manual tanpa kunci idempotensi |
| Devices | `device_sessions`, `session_devices (capability jsonb)`, `video_segments` + RPC `claim_next_segment`, `requeue_stale_segments` | antrean satu jenis pekerjaan, tanpa prioritas |
| Level | `play_minutes`, `xp_ledger`, `anti_cheat_flags` | |
| Lain | payments/wallets/withdrawals/fee_settings, venues/courts/slots (PostGIS), equipment, community, feed, notifications, `admin_audit_log` | |

---

## 4. Daftar fitur existing

| Modul | Status di kode | Relevansi untuk rencana ini |
| --- | --- | --- |
| accounts, auth-otp, role-requests | jalan | RBAC dasar dipakai ulang; tambah role AI Lab |
| venues (geo), open-play, payments (LxPay QRIS), bracket, equipment | jalan | Open Play **dipakai ulang**, tidak dibuat ulang |
| match | jalan: start/pause/resume/finish/timeout/hydration, update bersyarat status | jadi inti session management |
| scoring | jalan: rules per cabang (`rules/basketball.ts`, `futsal.ts`, `badminton.ts`, `tennis.ts`, `padel.ts`, `games-and-sets.ts`), replay event, usulan AI, koreksi/void/reset, statistik | jadi **engine skor bersama** personal & open play |
| devices | jalan: pairing kode 6 karakter, peran kamera home/away/controller, capability, heartbeat, consent, kalibrasi, signed upload, ingest event | dipakai ulang untuk sesi kamera |
| level, community, feed, notifications, admin, vip (stub) | jalan / stub | di luar fokus fase awal |
| yolo: basketball, futsal, badminton, padel | logika ada, **belum diuji pada klip nyata/GPU** | heuristik event dipakai ulang dalam bentuk streaming |
| yolo: tennis | **stub** (`process()` selalu `[]`) | lihat bug B6 |
| yolo: calibration, anti_cheat, jobs worker + `/metrics` | jalan | |
| yolo: demo live WS (`/live/{sport}/{pin}`) | deteksi objek saja, tanpa skor, tanpa auth | titik awal pipeline live, perlu ditulis ulang |

---

## 5. Bug yang ditemukan (belum diperbaiki — menunggu konfirmasi)

| # | Severity | Modul | Bug | Akar masalah | Usulan perbaikan |
| --- | --- | --- | --- | --- | --- |
| B1 | **Tinggi** (keamanan) | auth-otp | Batas 5 percobaan OTP bisa dilewati dengan request paralel | `attempts` dibaca lalu di-update terpisah (`service.ts` ~L184–211), tidak atomik | RPC `update … set attempts = attempts + 1 where id = … and attempts < 5 returning` sebelum membandingkan hash + test paralel |
| B2 | **Tinggi** (realtime) | frontend match | WebSocket status/timer match selalu ditolak (4401), jatuh ke polling 15 detik | `matchApi.liveUrl()` tidak menyertakan token, padahal `liveRoute` mewajibkannya | Samakan dengan `scoringApi.liveUrl` (token) + tambahkan reconnect dengan backoff di ketiga hook live (`useLiveMatch`, `useScoreboard`, `useSessionLive`) yang sekarang tidak pernah menyambung ulang |
| B3 | **Tinggi** (otorisasi/privasi) | match, scoring | Setiap user login bisa membaca match siapa pun: `GET /match/:id`, `GET /scoring/:matchId`, `/stats`, dan subscribe WS `match:{id}` | `liveRoute` kanal match tanpa `authorize` (TODO di kode), endpoint baca hanya `requireRole()` | Helper `canViewMatch` (pemilik, Coach open play, peserta terkonfirmasi, admin) dipakai di semua endpoint baca & WS |
| B4 | **Tinggi** (integritas skor) | scoring | Skor manual bisa ganda (double tap / retry jaringan) dan dua request bersamaan bisa sama-sama lolos validasi | Tidak ada kunci idempotensi untuk input manual; pola baca→validasi→insert tanpa kunci/versi | Kolom `client_event_id` + unique `(match_id, client_event_id)`, dan `matches.score_version` dengan append event lewat RPC bersyarat versi (optimistic concurrency) |
| B5 | **Tinggi** (integritas skor) | scoring | Skor masih bisa diubah/di-reset setelah match `finished`/`cancelled` | `addScoreEvent`/`review`/`void`/`reset` hanya cek "selesai menurut aturan", bukan `matches.status` | Tolak dengan `MATCH_CLOSED` kecuali alur koreksi pasca-match yang tercatat di audit |
| B6 | **Tinggi** (AI, fungsi palsu) | yolo tennis, worker | Sesi tennis diproses, segmen dihapus, tetapi **tidak pernah ada event** — terlihat seperti "tidak ada poin" | `TennisDetector.process()` stub mengembalikan `[]` tapi terdaftar; worker juga jatuh ke `"basketball"` bila sesi tanpa sport | Detektor yang belum siap harus menandai segmen `failed: DETECTOR_NOT_IMPLEMENTED` (atau tidak didaftarkan), dan sesi tanpa sport ditolak, bukan ditebak |
| B7 | **Tinggi** (keamanan infra) | yolo-service | `.env.example` mengaktifkan `LIVE_DEMO_ENABLED=true`, `docker-compose` mem-bind API di `0.0.0.0:8000`; WS demo hanya dilindungi PIN 6 digit dan membocorkan pesan exception | Konfigurasi demo terbawa ke contoh produksi | Default `false` di contoh env, bind `127.0.0.1`, auth tiket bertanda tangan (dibangun di Fase 2), pesan error generik |
| B8 | Sedang (keamanan) | core/realtime | Token Supabase dikirim di query string `?token=` → bisa tercatat di log proxy/CDN | Browser WS tidak bisa set header | Tiket WS berumur pendek (≤60 dtk, sekali pakai, terikat kanal) dari endpoint REST |
| B9 | Sedang (keamanan) | devices | Rate limit tebak kode sesi hanya di memori isolate Worker (`AttemptLimiter`) → tidak efektif di Cloudflare (banyak isolate, reset) | Pola server Node tunggal dipakai di Workers | Limiter di Durable Object / Postgres / binding Rate Limiting Cloudflare |
| B10 | Sedang (realtime AI) | yolo live | Frame masuk diproses berurutan tanpa membuang frame basi; satu lock inferensi global per cabang | Hanya antrean keluar yang dibatasi (`maxsize=1`) | Slot "frame terbaru menang" per kamera + micro-batching (Fase 2) |
| B11 | Sedang | scoring | `setPlayerPoints` dan `addFoul` tidak memeriksa pemain adalah peserta match | Validasi hilang | Cek terhadap peserta bracket/match |
| B12 | Rendah–Sedang | payments | `PAYMENT_PROVIDER=fake` bisa aktif di production | Tidak ada guard `NODE_ENV` | Tolak `fake` saat `NODE_ENV=production` |
| B13 | Rendah (defense in depth) | migrasi | Fungsi `open_play_*`, `payments_settle`, `wallet_withdraw`, `venues_nearby` hanya di-revoke dari `anon, authenticated`, tidak dari `public` | Postgres memberi EXECUTE ke PUBLIC secara default | Migrasi baru `revoke … from public` (saat ini tertahan oleh RLS karena fungsi SECURITY INVOKER) |
| B14 | Rendah | auth-otp | `OTP_PEPPER` jatuh ke potongan service-role key bila kosong | Fallback praktis | Wajibkan `OTP_PEPPER` di production |
| B15 | Rendah | repo | `supabase/.temp/` (project-ref, pooler-url) tidak di-ignore; file liar `backend/open-next.config.ts` | `.gitignore` belum lengkap | Tambah ke `.gitignore`, hapus file liar setelah dicek |
| B16 | Rendah | yolo worker | `gc.collect()` + `torch.cuda.empty_cache()` setiap segmen | Membersihkan cache GPU tiap pekerjaan memperlambat | Hanya saat tekanan VRAM |

Setiap perbaikan di atas akan disertai test regresi (vitest/pytest). Audit lanjutan yang belum
tercakup di sesi ini: build OpenNext, uji migrasi di DB nyata, uji responsif mobile, dan audit penuh
modul community/equipment/feed/payments end-to-end.

---

## 6. Arsitektur target (usulan)

Prinsip: **tidak membuat sistem kedua**. `matches` + `score_events` + rules engine yang ada menjadi
satu-satunya sumber kebenaran skor. AI hanya mengusulkan kejadian; backend memvalidasi dan menyimpan.

```
Kamera (browser/HP) ──(1) minta tiket──► API (Worker)
     │                                     │ pilih worker (router), buat inference_session
     │◄──── tiket bertanda tangan + URL ───┘
     │
     └─(2) frame JPEG 5–10 FPS via WSS──► GPU Worker (lokal via Cloudflare Tunnel / sewa)
                                            ingest → slot frame terbaru → micro-batch YOLO (GPU)
                                            → tracker ringan (CPU) → event state machine per cabang
                                            → kandidat event (event_id deterministik, timestamp, confidence)
                                                 │ (3) POST /ai/events (kredensial per worker)
                                                 ▼
                         API: validasi aturan + dedupe + kebijakan (suggest / auto) → score_events
                                                 │ (4) publish
                                                 ▼
                         Durable Object per match → WS terautentikasi → controller & penonton

Rekaman kualitas lebih tinggi (opsional, setelah keputusan retensi) ──multipart presigned──► R2
Pekerjaan latar (analisis, highlight, dataset, training) ──► tabel ai_jobs (prioritas) ◄── worker pull
```

Keputusan desain kunci:
1. **Transport live**: frame JPEG resolusi rendah lewat WebSocket langsung ke GPU worker (bukan lewat
   Worker/Durable Object/R2). Sederhana dan jalan di browser HP. Konsekuensi bandwidth: ±25–40 KB/frame
   → **±1–3 Mbps per kamera, ±70–140 Mbps untuk 50 kamera** ke GPU host. Untuk PC lokal ini kemungkinan
   besar batas pertama. Antarmuka ingest dibuat bisa diganti WebRTC/H.264 (±0,3–0,6 Mbps per kamera,
   decode NVDEC) bila benchmark membuktikan perlu. Angka ini estimasi, harus diukur.
2. **Isolasi per match**: state tracker & event engine per `inference_session` di worker; skor
   otoritatif tetap di Postgres. Worker mati = state tracker hilang, skor tidak hilang.
3. **Prioritas GPU**: proses live dan proses latar (analisis/training) dipisah; proses latar hanya
   mengambil job bila headroom live cukup, dan training di worker/GPU terpisah bila memungkinkan.
4. **Validasi event**: tidak ada satu deteksi = satu poin. Event engine memakai konfirmasi multi-frame
   (track konsisten, lintasan melewati zona kalibrasi, confidence rata-rata), backend menolak event
   duplikat (`event_id`), di luar urutan waktu, atau melanggar rules cabang.
5. **Kebijakan skor AI per match** (`ai_mode`): `suggest` (perilaku sekarang, Coach konfirmasi) atau
   `auto_review` (diterapkan otomatis bila lolos ambang & validasi, bisa di-void, semua tercatat).
6. **Routing GPU**: registry `ai_workers` + heartbeat 5 detik; alokasi lengket per sesi; failover tidak
   diam-diam — klien diberi tahu "AI dipindah, deteksi dimulai ulang".
7. **Penjadwal tanpa infrastruktur baru**: tabel `ai_jobs` dengan klaim `for update skip locked`
   berurut prioritas (pola sama dengan `claim_next_segment`), Cron Trigger Worker untuk housekeeping.

### Perubahan skema yang diusulkan (aditif, tidak ada drop)

| Fase | Perubahan |
| --- | --- |
| 0 | RPC atomik OTP; `revoke … from public` untuk fungsi existing |
| 1 | `matches`: `context` (`open_play`/`personal`), `visibility`, `ai_mode`, `score_version`; `score_events`: `client_event_id` + unique per match; `open_plays`: `invite_code`, `visibility`; tabel `realtime_tickets` (atau tiket stateless bertanda tangan) |
| 2 | `ai_workers`, `ai_worker_metrics` (rollup), `inference_sessions`, kolom `model_version_id` di `score_events.detail` |
| 3 | `media_objects` (metadata R2), `ai_jobs`, `ai_job_events` (log/progres), dead-letter via status |
| 4 | `match_recordings`, `analysis_runs`, `player_tracks` (ringkasan), `performance_reports`, `court_calibrations` (homografi) |
| 5 | `datasets`, `dataset_versions`, `dataset_items`, `label_classes`, `annotations`, `training_jobs`, `model_versions`, `model_evaluations`, `model_deployments` |
| 6–7 | `gpu_providers`, `gpu_cost_ledger`, `inference_policies` (per tier Free/Pro), `device_capability_profiles` |
| Role | `alter type app_role add value 'ai_admin'` (aditif) |

---

## 7. Tahapan implementasi

Urutan mengikuti prioritas Anda: skor & sesi benar dulu, lalu inferensi, analitik, AI Lab, orkestrasi GPU.
Setiap fase = beberapa PR kecil ke `main` (sesuai `rules.md`), dengan test, migrasi, dan dokumentasi.

| Fase | Isi | Butuh migrasi DB | Bukti selesai |
| --- | --- | --- | --- |
| **0. Stabilisasi** | Perbaikan B1–B16 + test regresi; pasang ruff; perbarui README/rules.md agar sesuai arsitektur Hono/Cloudflare | Ya, kecil (RPC OTP, revoke) | Semua test + test regresi baru hijau |
| **1. Sesi & scoring** | Menu/tombol **Real-Time Scoring**; personal scoring (role `user` boleh membuat match `personal`); helper izin `canControlMatch`/`canViewMatch`; append skor idempoten + atomik; `ai_mode`; undangan Open Play (kode/tautan) memakai Open Play existing; tiket WS + reconnect; ekspor hasil | Ya | Test izin personal vs open play, test duplikat/konkurensi, test WS |
| **2. Pipeline live v1** | Live server di yolo-service (tiket, slot frame terbaru, micro-batch dengan batas tunggu, tracker, event engine streaming dari heuristik existing), endpoint event per worker, registry + heartbeat + router local/rented/auto, dokumen Cloudflare Tunnel; **harness load test** (replay video sebagai N kamera) | Ya | Laporan benchmark 1/5/10/20/50 kamera dengan model & video Peluit: throughput, p50/p95, drop, CPU/RAM/VRAM, error rate |
| **3. R2 & scheduler** | Abstraksi storage, presigned + multipart R2, lifecycle, `media_objects`, `ai_jobs` (prioritas, retry, idempotensi, timeout, cancel, backpressure) | Ya | Test job: duplikat, retry, cancel, worker mati |
| **4. Analitik pasca-match** | Setelah keputusan retensi: rekaman → R2 → job per segmen → deteksi/tracking → penugasan pemain (manual dulu) → laporan; metrik fisik hanya bila ada kalibrasi homografi, selain itu ditandai "relatif/tidak terkalibrasi" | Ya | Job dapat diulang, status Pending/Processing/Completed/Failed |
| **5. AI Lab** | Dataset (R2, versi, split, cek kualitas & duplikat), anotasi bbox, training job, evaluasi (P/R/mAP/confusion), registry, staging/production, approval, rollback; model aktif dikunci per sesi agar deploy tidak mengganggu match berjalan | Ya | Model tidak pernah naik production tanpa approval |
| **6. Orkestrasi GPU & monitoring** | Adapter provider sewa (antarmuka umum), scale up/down, biaya; dasbor admin (match aktif, kamera, FPS, latensi p95, GPU/VRAM, antrean, error) + alert | Ya | Uji skenario worker offline, tunnel putus, video putus |
| **7. On-device** | Benchmark di browser (ONNX Runtime Web: WebGPU → WASM), klasifikasi kapabilitas, kebijakan per tier dari admin, model terkuantisasi, fallback ke GPU tanpa event ganda; hasil device tetap divalidasi server | Ya | Test routing & failover |
| **8. Fitur platform** | Turnamen, athlete/coach management, AI match intelligence, referee assistant, perluasan komunitas | Ya | Per fitur |
| **9. Redesain UI** | Setelah referensi HTML diberikan | Tidak | Semua fungsi existing tetap jalan |
| **10. Validasi akhir** | Regresi penuh, e2e, load test bertahap, verifikasi deploy, daftar keterbatasan | - | Laporan akhir |

UI di Fase 1–8 dibuat fungsional memakai komponen/gaya yang sudah ada; tidak ada redesain visual
sebelum HTML referensi diberikan.

---

## 8. Risiko perubahan

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Migrasi production belum pernah diverifikasi (`MODULES.md`) dan tidak ada Supabase lokal/Docker di mesin ini | Migrasi baru bisa gagal di DB yang skemanya berbeda | Butuh proyek Supabase staging atau Docker lokal sebelum `db push`; semua migrasi aditif & bisa dibalik |
| Kepemilikan modul (`rules.md` §3): scoring/devices milik Aldo, match/open-play milik Jonathan, migrasi & core butuh 2 approval | PR tertahan / konflik dengan kerja tim | PR kecil per modul, minta review pemilik; koordinasi dulu |
| Kebijakan privasi video (`rules.md` §9) melarang menyimpan video | Analitik pasca-match & highlight tidak boleh jalan tanpa perubahan kebijakan | Keputusan tertulis di proposal + teks persetujuan baru + retensi R2 |
| Bandwidth & CPU PC lokal (DDR3) | 50 kamera kemungkinan tidak muat di satu PC lokal | Benchmark bertahap; WebRTC/H.264 atau GPU sewa untuk sisa kapasitas |
| Akurasi model: belum ada bobot fine-tune; tennis belum ada; basket 2/3 poin belum bisa dibedakan | Skor otomatis tidak akurat | Mode `suggest` sebagai default, AI Lab untuk melatih model per cabang, klaim akurasi hanya dari evaluasi |
| Backend dan frontend satu Worker | Error backend ikut menjatuhkan situs; batas CPU Worker | Pertimbangkan Worker API terpisah di fase GPU/monitoring |
| Tidak ada CI (sesuai `rules.md`) | Regresi lolos ke `main` | Skrip validasi lokal wajib sebelum PR; hasil dicantumkan di PR |

---

## 9. Keputusan yang dibutuhkan dari Anda

1. **Retensi video**: boleh menyimpan rekaman match di R2 untuk analitik (berapa lama, siapa yang boleh
   melihat, persetujuan pemain)? Tanpa ini Fase 4 tidak bisa dimulai.
2. **Skor AI untuk personal scoring**: otomatis diterapkan (`auto_review`) atau tetap usulan yang
   dikonfirmasi (`suggest`)?
3. **Transport live**: setuju JPEG-over-WebSocket dulu (direkomendasikan), WebRTC menyusul bila benchmark
   menuntut?
4. **Provider GPU sewa** yang diprioritaskan untuk adapter pertama (mis. RunPod/Vast.ai/Lambda/lainnya),
   atau cukup "server sewa dengan endpoint statis" dulu?
5. **Anotasi**: bangun anotator bbox minimal di Peluit (direkomendasikan untuk review/koreksi) dan
   impor/ekspor format YOLO, atau integrasi Label Studio/CVAT untuk pelabelan massal?
6. **Storage existing**: media profil/komunitas tetap di Supabase Storage (direkomendasikan), R2 untuk
   file AI & rekaman?
7. **Visibilitas hasil match**: hanya peserta + Coach, atau boleh publik bila pemilik mengizinkan?
8. **Lingkungan uji DB**: apakah ada proyek Supabase staging yang boleh dipakai untuk menguji migrasi?
9. **Data benchmark**: video pertandingan nyata dan bobot model yang akan dipakai untuk load test.

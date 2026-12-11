# Modul devices: Device dan deteksi AI

Pairing sampai 3 device per sesi (kamera home, kamera away, controller) lewat QR atau kode sesi. Kamera mengunggah segmen video langsung ke Supabase Storage lewat signed URL, yolo-service mengambil dari antrean dan mengirim event ke endpoint /events.

Controller pertandingan dapat memakai kamera belakang ponsel atau mengirim video MP4/WebM (maksimal 50 MB dan 10 menit per klip). Video masuk ke bucket `segments` melalui signed URL yang sama dan diproses oleh worker YOLO production.

| | |
| --- | --- |
| Pemilik | dev-c (Skor, device, dan AI olahraga tim) |
| Fase | 3 |
| Prefix API | `/api/v1/devices` |
| Bergantung pada | match (`getMatchSettings`), scoring (`ingestSuggestedEvents`), level (`ingestPlayActivity`, belum ada: `TODO(integration)`) |
| Tabel | `device_sessions`, `session_devices`, `video_segments`; bucket Storage `segments`; memakai `core_rate_limits` lewat `core/rate-limit.ts` |

## Endpoint

| Method | Path | Fungsi | Akses | Request |
| --- | --- | --- | --- | --- |
| POST | `/sessions` | Buat sesi pairing (kode 6 karakter, berlaku 30 menit) | coach | `{ matchId?, sport? }` |
| POST | `/sessions/join` | Pasang device dengan kode | login | `{ code, role }` |
| GET | `/sessions/:id` | Status sesi dan device (kode hanya untuk Coach sesi) | Coach sesi atau device | - |
| POST | `/sessions/:id/capability` | Laporkan resolusi, FPS, baterai; balikan berisi peringatan | device | `{ width, height, fps, webgpu?, connection?, batteryLevel?, charging? }` |
| POST | `/sessions/:id/heartbeat` | Isi `last_seen_at` (status online) | device | - |
| POST | `/sessions/:id/consent` | Catat persetujuan pemain (`consent_at`), idempoten | Coach sesi atau kamera | `{ agreed: true }` |
| POST | `/sessions/:id/calibration` | Simpan kalibrasi (`contracts/calibration.schema.json`) | Coach pemilik sesi atau kamera yang terpasang (hanya sisi sendiri) | kalibrasi |
| POST | `/sessions/:id/segments/sign` | Signed URL unggah segmen, path `{sessionId}/{deviceId}/{seq}` | kamera | `{ seq, sizeBytes, mimeType, startOffsetMs, durationMs }` |
| POST | `/sessions/:id/segments/:segmentId/uploaded` | Cek file ada di Storage, lalu status `queued`; idempoten | kamera | - |
| POST | `/events` | Terima batch kejadian dari yolo-service, hasil per event | x-service-key | `ingestEventsBody` |
| WS | `/sessions/:id/live?ticket=` | Status device langsung (`{ type: "session" }`). Tiket sekali pakai dari `POST /api/v1/realtime/tickets { channel: "devices:<id>" }` | Coach sesi atau device | - |

Kode error khusus: `SESSION_CODE_INVALID` (404), `TOO_MANY_ATTEMPTS` (429, 10 kode salah per 10 menit per user, dihitung di Postgres), `ROLE_TAKEN` (409), `ALREADY_JOINED` (409), `CONSENT_REQUIRED` (409), `SEGMENT_ALREADY_UPLOADED` (409), `SEGMENT_NOT_UPLOADED` (409), `SEGMENT_TOO_LARGE` (413), `CALIBRATION_SPORT_MISMATCH` (400), `SESSION_CLOSED` (409).

Aturan:
- Satu peran hanya satu device per sesi; controller hanya Coach pemilik sesi.
- Kamera tidak bisa minta signed URL sebelum persetujuan pemain dicatat.
- Peringatan kemampuan kamera: `RESOLUTION_BELOW_1080P`, `FPS_BELOW_30`, `NOT_CHARGING`. Angka dari syarat awal proposal, belum hasil uji (`TODO(decision)` #12).
- Kamera menandai empat sudut lapangan pada pratinjau lokal setelah consent; sesi mengembalikan `calibrationLayout` dan `calibratedCameras` agar kedua sisi memakai layout yang sama.
- Ingest: `basket_made`, `goal`, `ball_landed` ke scoring (status `suggested`, idempoten lewat `event_id`); `play_activity` ke level.

## Untuk modul lain

- `createDevicesApi(ctx).getSession(id)`: status sesi tanpa kode pairing (dipakai match).

## Asumsi dan keputusan yang belum final
- `TODO(decision)`: format segmen. Memakai potongan MediaRecorder, satu siklus recorder per segmen 30 detik (`docs/decisions/video-segment-format.md`).
- `TODO(decision)`: batas antrean offline di device (#4). Sementara 1 GB di IndexedDB.
- `TODO(decision)`: siapa yang boleh membuat sesi tanpa Coach (XP solo). Sementara hanya role coach.
- `TODO(decision)`: masa berlaku kode (30 menit).
- Batas percobaan kode (10 per 10 menit, sliding window, key `devices:join:<userId>`) disimpan di Postgres lewat `core_rate_limit_consume`/`core_rate_limit_refund` (migrasi `20261205090200_core_rate_limits.sql`), supaya berlaku di semua isolate Cloudflare Workers (audit B9). Percobaan dicatat di depan secara atomik; kode benar hanya mengembalikan percobaannya sendiri (refund), jadi hanya kode salah yang terhitung dan kode salah sebelumnya tetap tercatat sampai keluar dari jendela (mencegah reset batas dengan menyelipkan kode valid). Error database membuat join gagal (fail-closed). Bila lookup sesi gagal karena error database, percobaan juga di-refund sebelum error diteruskan; satu-satunya celah tersisa adalah Worker mati di antara `consume` dan `refund` (paling banyak satu percobaan ekstra, hilang sendiri setelah 10 menit). Respons 429 `TOO_MANY_ATTEMPTS` menyebut lama tunggu di pesannya ("coba lagi dalam N detik/menit"); belum ada header `Retry-After` karena `AppError` belum mendukung header.
- SQL limiter (`20261205090200_core_rate_limits.sql`) dan migrasi revoke (`20261205090400_security_revoke_public_execute.sql`) diuji di test repo hanya lewat tiruan JavaScript di fake rpc; SQL aslinya baru dicek dengan PGlite di luar repo. Sebelum deploy, jalankan `supabase db reset` (atau terapkan migrasi) di staging dan cek `core_rate_limit_consume`/`core_rate_limit_refund` sekali dengan service role.
- `TODO(integration)`: `level.ingestPlayActivity` belum ada; event `play_activity` dijawab `skipped`.
- `TODO(integration)`: `start_offset_ms` dihitung dari awal rekaman kamera, belum diselaraskan dengan timer match.
- `TODO(integration)`: QR belum dirender (library belum dipasang); layar Coach menampilkan kode dan tautan `/device/pair?code=`.
- Kolom offset bernama `start_offset_ms` (bukan `started_at_ms` seperti di `prompts/INTEGRATION.md`) karena worker `jobs` sudah membaca nama itu.

## Checklist

- [x] Migrasi: `20261112100000_devices_consent_and_segment_timing.sql`, limiter: `20261205090200_core_rate_limits.sql`
- [x] `schema.ts`, `code.ts`, `service.ts` dengan test (`code.test.ts`, `service.test.ts`, `calibration.test.ts`)
- [x] `routes.ts` (tidak ada `todo(...)` tersisa)
- [x] Frontend: `/coach/session/new`, `/device/pair`, `/device/camera/[sessionId]`
- [x] Kalibrasi lapangan via preview kamera dan simpan kalibrasi per sisi
- [ ] Typecheck, test, build belum dijalankan di sesi penulisan (dependensi belum terpasang)
- [ ] `supabase db reset` belum dijalankan
- [ ] Uji layar kamera di HP Android dan iPhone (rencana di memo format segmen)

# Variabel lingkungan (env)

## Backend API Cloudflare Worker

Set public/non-sensitive values sebagai Worker Variables dan kredensial sebagai Worker Secrets. Contoh lokal ada di `frontend/.dev.vars.example`.

| Variabel | Kategori | Isi |
| --- | --- | --- |
| `APP_ENV` | Variable | `development` (default), `staging`, atau `production`. **Wajib `production` di Worker production.** Guard production memakai variabel ini, bukan `NODE_ENV` (Worker tidak men-set `NODE_ENV`) |
| `CORS_ORIGINS` | Variable | Origin frontend tambahan yang diizinkan, dipisah koma; `https://peluit.leonxlab.com` selalu diizinkan |
| `SUPABASE_URL` | Variable | URL proyek Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | Service-role key; backend saja, jangan pernah ke frontend |
| `YOLO_SERVICE_KEY` | Secret | Kunci acak minimal 16 karakter, sama dengan konfigurasi yolo-service |
| `RESEND_API_KEY` | Secret | API key Resend untuk pengiriman OTP. Saat `APP_ENV=production` dan nilainya kosong, permintaan kode OTP menjawab `503 OTP_NOT_CONFIGURED` (kode tidak pernah ditulis ke log). Di luar production, nilai kosong menulis kode ke log untuk uji lokal |
| `RESEND_FROM_EMAIL` | Variable | Pengirim yang domainnya sudah diverifikasi, mis. `No-Reply Peluit <peluit@id.leonxlab.com>` |
| `OTP_PEPPER` | Secret | Nilai acak minimal 32 karakter untuk hash OTP. Saat `APP_ENV=production` dan nilainya kosong/kurang dari 32 karakter, kirim/verifikasi OTP menjawab `503 OTP_NOT_CONFIGURED` (app tetap jalan). Di luar production, nilai kosong jatuh ke potongan service-role key dengan peringatan di log |
| `PAYMENT_PROVIDER` | Variable | `fake` untuk test; gunakan `lxpay` hanya setelah kredensial production terverifikasi. `fake` ditolak saat `APP_ENV=production` (checkout/webhook menjawab `503 PAYMENT_PROVIDER_NOT_CONFIGURED`) |
| `PAYMENT_WEBHOOK_SECRET` | Secret | Secret webhook provider yang aktif |
| `LXPAY_API_KEY` | Secret | API key merchant LxPay |
| `LXPAY_WEBHOOK_SECRET` | Secret | Secret verifikasi webhook LxPay |
| `LXPAY_BASE_URL` | Variable | Default `https://leonxlab.app` |
| `PORT` | Lokal saja | Port server lokal, default `3001` |
| `NODE_ENV` | Lokal saja | `development`, `test`, atau `production`; tidak dipakai untuk guard production (lihat `APP_ENV`) |

Binding `REALTIME` adalah Durable Object namespace dan didefinisikan di `frontend/wrangler.jsonc`, bukan secret.

## Frontend (Next.js/OpenNext)

Variabel `NEXT_PUBLIC_*` masuk ke bundle browser dan bukan tempat menyimpan secret.

| Variabel | Isi |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Origin Worker yang sama, mis. `https://<worker-domain>` |
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/publishable key |
| `NEXT_PUBLIC_APP_MODE` | Default `production` |
| `NEXT_PUBLIC_YOLO_SERVICE_URL` | Hanya untuk demo YOLO browser; jangan arahkan ke localhost pada deployment production |

## YOLO service (host GPU lokal/sewa)

| Variabel | Isi |
| --- | --- |
| `SUPABASE_URL` | URL proyek Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key di host GPU; simpan sebagai secret |
| `BACKEND_URL` | Origin publik Worker, mis. `https://<worker-domain>` |
| `YOLO_SERVICE_KEY` | Nilai sama dengan Worker Secret |

## Integrasi antar host

1. **YOLO → Worker**: YOLO membuat request outbound `POST {BACKEND_URL}/api/v1/devices/events` dengan header `x-service-key`. Worker memvalidasi key; payload mengikuti `contracts/detection-event.schema.json` dan aman dikirim ulang menggunakan `event_id`.
2. **YOLO ↔ Supabase**: job, segmen video, dan model diambil/diunggah langsung melalui Supabase. Video tidak dialirkan melalui Worker.
3. **Frontend → API**: `NEXT_PUBLIC_API_URL` mengarah ke origin Worker yang sama, sehingga `/api/v1/*` dan halaman Next.js berbagi domain.

Tidak ada koneksi masuk dari Cloudflare ke mesin GPU; GPU dapat berada di balik NAT. Jangan menaruh service-role key atau `YOLO_SERVICE_KEY` di frontend, log, atau repository.

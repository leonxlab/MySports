# Deploy

| Layanan                              | Tempat                            | Folder                   |
| ------------------------------------ | --------------------------------- | ------------------------ |
| Database, auth, storage              | Supabase                          | `supabase/`              |
| Frontend Next.js/OpenNext + API Hono | Satu Cloudflare Worker dan domain | `frontend/` + `backend/` |
| Realtime WebSocket                   | Cloudflare Durable Objects        | Binding `REALTIME`       |
| YOLO inference                       | Host GPU lokal/sewa               | `yolo-service/`          |

## Prasyarat

- Node.js 20 atau lebih baru.
- Akun Cloudflare dengan Workers aktif.
- Proyek Supabase yang migrasinya sudah diterapkan.
- Dependencies backend dan frontend terpasang, karena Worker frontend mengimpor entrypoint API:

```powershell
cd backend
npm ci
cd ..\frontend
npm ci
npx wrangler login
```

Jalankan perintah Wrangler berikut dari folder `frontend`.

## Environment Cloudflare

Atur `APP_ENV`, `CORS_ORIGINS`, `LXPAY_BASE_URL`, `PAYMENT_PROVIDER`, `RESEND_FROM_EMAIL`, dan `SUPABASE_URL` sebagai Worker Variables. Masukkan kredensial sebagai Worker Secrets, bukan ke `wrangler.jsonc`, Git, atau bundle frontend:

```powershell
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put YOLO_SERVICE_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put OTP_PEPPER
npx wrangler secret put PAYMENT_WEBHOOK_SECRET
npx wrangler secret put LXPAY_API_KEY
npx wrangler secret put LXPAY_WEBHOOK_SECRET
```

Set `APP_ENV=production` sebagai Worker Variable di Worker production (staging: `APP_ENV=staging`). Tanpa nilai ini guard production tidak aktif: `PAYMENT_PROVIDER=fake` tidak ditolak dan OTP boleh memakai pepper fallback. Dengan `APP_ENV=production`, `PAYMENT_PROVIDER=fake` membuat checkout/webhook menjawab `503 PAYMENT_PROVIDER_NOT_CONFIGURED`, `OTP_PEPPER` yang kosong atau kurang dari 32 karakter membuat endpoint OTP menjawab `503 OTP_NOT_CONFIGURED`, dan `RESEND_API_KEY` yang kosong membuat permintaan kode OTP menjawab `503 OTP_NOT_CONFIGURED` (kode tidak pernah ditulis ke log Worker); sisa aplikasi tetap berjalan.

Gunakan key acak minimal 32 karakter untuk `YOLO_SERVICE_KEY` dan `OTP_PEPPER`. Isi `CORS_ORIGINS` dengan origin aplikasi Cloudflare yang tepat. `SUPABASE_SERVICE_ROLE_KEY` hanya digunakan backend; frontend memakai anon key.

Untuk build lokal, isi `frontend/.env.local` dengan variabel publik berikut. Jangan masukkan secret backend ke file ini:

```dotenv
NEXT_PUBLIC_API_URL=https://<worker-domain>
NEXT_PUBLIC_SITE_URL=https://<app-domain>
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
```

`NEXT_PUBLIC_API_URL` harus origin Worker yang sama, bukan URL API terpisah atau `localhost`. Frontend dan endpoint `/api/v1/*` kemudian berbagi domain. Binding `REALTIME` dan migrasi Durable Object sudah didefinisikan di `frontend/wrangler.jsonc`.
`keep_vars: true` menjaga Worker Variables yang dikelola di Cloudflare Dashboard tetap ada saat deploy; tanpa ini, Wrangler dapat menghapus variabel dashboard yang tidak tercantum di konfigurasi. Pastikan setidaknya `SUPABASE_URL` tersedia di Worker.

Set `NEXT_PUBLIC_SITE_URL` ke origin produksi sebelum build agar Google OAuth kembali ke domain aplikasi. Di Supabase Auth, tetapkan URL tersebut sebagai Site URL dan tambahkan URL lokal/staging/produksi yang dipakai sebagai Redirect URLs. Pastikan Google OAuth client mengizinkan callback Supabase yang ditampilkan pada konfigurasi provider.

## Supabase

Jalankan perintah Supabase dari root repository. Database production saat ini sudah sinkron dengan migrasi lokal. Periksa sebelum mengirim migrasi baru:

```powershell
npx supabase link --project-ref <project-ref>
npx supabase migration list --remote
npx supabase db push --remote --dry-run
```

Jangan jalankan `db push` tanpa `--remote` kecuali Supabase local stack memang sedang berjalan. Pastikan bucket `media`, `segments`, dan `models` tersedia.

## Build dan deploy Cloudflare

Jalankan typecheck dan test backend, lalu typecheck dan preview Worker dari folder masing-masing:

```powershell
cd ..\backend
npm run typecheck
npm test
cd ..\frontend
npm run typecheck
npm run preview:cloudflare
```

Jika preview berhasil dan secrets/variables serta `NEXT_PUBLIC_*` sudah diisi, deploy:

```powershell
npm run deploy:cloudflare
```

Wrangler akan deploy Worker `peluit-web`, binding Durable Object realtime, dan frontend OpenNext. Setelah deploy, cek `https://<worker-domain>/health` dan endpoint API yang memerlukan autentikasi. Hubungkan custom domain dari Cloudflare Workers → Settings → Domains & Routes.

OpenNext memperingatkan bahwa build di Windows/PowerShell belum sepenuhnya didukung; gunakan WSL jika build lokal gagal atau tidak konsisten. Wrangler juga memperingatkan bahwa binding Durable Object internal tidak tersedia pada local preview ini, jadi preview lokal bukan bukti realtime production berfungsi. Uji WebSocket pada staging Cloudflare sebelum go-live.

`frontend/next.config.mjs` menetapkan `outputFileTracingRoot` ke folder aplikasi agar struktur `.next/standalone` cocok dengan package root OpenNext (`frontend/package-lock.json`). Jangan mengubah tracing root ke folder induk repository tanpa menyesuaikan konfigurasi OpenNext; hal itu membuat build mencari `pages-manifest.json` pada lokasi yang berbeda.

Node.js 22 dapat menampilkan `[DEP0040]` dari dependency transitif `cloudflare → node-fetch → whatwg-url`; ini peringatan deprecation upstream dan tidak menggagalkan build. Verifikasi Durable Object dengan `npx wrangler deploy --dry-run`: hasil yang benar mencantumkan `env.REALTIME (RealtimeDurableObject)`. Peringatan saat Next.js local build saja bukan bukti bahwa class export hilang.

## YOLO pada host GPU

YOLO tetap di mesin GPU dan berkomunikasi keluar; Cloudflare tidak menghubungkan langsung ke localhost GPU. Di `yolo-service/.env`, isi:

```dotenv
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
BACKEND_URL=https://<worker-domain>
YOLO_SERVICE_KEY=<nilai-sama-dengan-secret-cloudflare>
```

`BACKEND_URL` adalah origin Worker, tanpa suffix `/api/v1`. YOLO mengirim hasil ke `POST {BACKEND_URL}/api/v1/devices/events` dengan header `x-service-key`. Worker mengambil pekerjaan dan file melalui Supabase; video tetap di Supabase Storage dan tidak melewati Worker.

Di host GPU, jalankan Docker/NVIDIA Container Toolkit, lalu:

```bash
cd yolo-service
docker compose up -d --build
docker compose exec worker python -m scripts.download_models <file>.pt
```

Uji koneksi outbound dari host GPU ke endpoint Worker menggunakan `x-service-key`. Jangan publikasikan port API YOLO ke internet jika tidak diperlukan.

## Catatan status

Backend API kini menggunakan Hono dan entrypoint satu Worker serta Durable Object sudah dikonfigurasi. Deployment production dan integration test Cloudflare/DO tetap perlu diverifikasi. DOKU dan iPaymu belum diimplementasikan; sandbox payment dan uji end-to-end dengan GPU nyata juga belum dilakukan. Media masih berada di Supabase Storage; migrasi ke R2 belum dilakukan dan memerlukan bucket R2 serta konfigurasi akses/domain sebelum cutover.

# Deploy

| Layanan | Tempat | Folder |
| --- | --- | --- |
| Database, auth, storage | Supabase | `supabase/` |
| Backend API (belum dimigrasi) | Heroku/Fastify | `backend/` |
| Frontend web | Cloudflare Workers/OpenNext | `frontend/` |
| yolo-service | GPU hosting sewa (belum dipilih) | `yolo-service/` |

## Supabase

1. Buat proyek di supabase.com. Catat project ref, URL, anon key, service role key.
2. `supabase link --project-ref <ref>` lalu `supabase db push`.
3. Cek bucket `media`, `segments`, `models` sudah ada (dibuat oleh migrasi pertama).
4. Paket gratis membatasi file 50 MB. Itu cukup untuk uji, tapi pilih paket sebelum peluncuran.

## Cloudflare Workers (frontend OpenNext)

Frontend Next.js menggunakan adapter OpenNext. Dari folder `frontend/`:

```bash
npm install
npx wrangler login
npm run preview:cloudflare
npm run deploy:cloudflare
```

Sediakan `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` pada environment build. Nilai `NEXT_PUBLIC_*` bersifat publik dan akan masuk ke bundle browser; jangan masukkan `SUPABASE_SERVICE_ROLE_KEY` atau kredensial provider. Local Worker env dapat dimulai dari `frontend/.dev.vars.example` (salin ke `.dev.vars`, file lokal tersebut diabaikan Git).

**Batasan saat ini:** ini hanya memindahkan frontend. API masih Fastify/Heroku, sehingga frontend dan API belum satu Worker/domain. Jangan matikan deployment API Heroku sampai port Hono dan tes kompatibilitasnya selesai.

## Heroku (backend Fastify saat ini)

Heroku men-deploy akar repo, sedangkan API ada di `backend/`. Cara paling ringkas: buildpack subdir.

```bash
heroku create <nama-app-api>
heroku buildpacks:add -i 1 https://github.com/timanovsky/subdir-heroku-buildpack
heroku buildpacks:add -i 2 heroku/nodejs
heroku config:set PROJECT_PATH=backend

heroku config:set \
  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  YOLO_SERVICE_KEY=... CORS_ORIGINS=https://<domain-vercel>
```

Lalu di dashboard Heroku: Deploy → GitHub → pilih repo → branch `main` → Enable Automatic Deploys. Cek buildpack itu masih terawat sebelum dipakai. Workflow CI GitHub Actions tidak digunakan; validasi dilakukan lokal sebelum merge.

Catatan:
- Router Heroku memutus request yang tidak dijawab dalam 30 detik. Karena itu video tidak pernah lewat backend, hanya signed URL.
- WebSocket jalan di dyno web biasa. Dengan lebih dari satu dyno, `RealtimeHub` perlu diganti (Supabase Realtime atau Redis).
- Kredit Heroku mahasiswa berakhir setelah 24 bulan. Siapkan anggaran sebelum itu.

## GPU hosting (yolo-service)

Penyedia dan jadwal nyala-matinya belum diputuskan (pertanyaan terbuka #3). Langkah di bawah berlaku untuk penyedia mana pun yang memberi mesin Linux dengan GPU NVIDIA dan Docker.

yolo-service berjalan di **host terpisah** dari app utama (frontend Cloudflare Workers + backend Fastify/Heroku). Titik temu dan variabel yang harus cocok dirangkum di [`docs/environment.md`](environment.md) bagian "Integrasi antar host".

1. Ukur dulu di laptop RTX: catat FPS, memori GPU, dan detik proses per menit video di `docs/benchmarks.md`. Pilih paket GPU dari angka itu.
2. Di mesin sewa: pasang Docker dan NVIDIA Container Toolkit.
3. `git clone` repo, lalu `git checkout yolo-vX.Y.Z` (hanya tag rilis).
4. `cd yolo-service && cp .env.example .env`, isi `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKEND_URL` (URL Heroku), `YOLO_SERVICE_KEY`.
5. `docker compose up -d --build`.
6. Unduh bobot: `docker compose exec worker python -m scripts.download_models <file>.pt`.
7. Cek `curl localhost:8000/gpu`, `curl localhost:8001/metrics`, dan lihat log worker.

Biaya GPU berjalan selama mesin menyala. Matikan mesin bila tidak ada match.

Worker mengekspos metrik antrean di port 8001. Docker Compose merestart layanan yang gagal,
memeriksa healthcheck API/worker, dan membatasi log container ke tiga file berukuran 10 MB.

## Rilis YOLO

```bash
git tag yolo-v0.1.0 && git push origin yolo-v0.1.0
```

Tag dibuat setelah versi itu lolos uji di laptop RTX.

## Checklist sebelum go-live

- [ ] `CORS_ORIGINS` berisi origin frontend Cloudflare produksi (dipisah koma, tanpa spasi).
- [ ] `YOLO_SERVICE_KEY` acak ≥16 karakter dan identik di backend dan yolo-service; rotasi dilakukan di keduanya bersamaan.
- [ ] Service role key hanya ada di backend dan yolo-service (server-side), tidak pernah di frontend.
- [ ] Smoke test: `curl https://<backend>/health` tanpa key → `{"status":"ok"}`; `curl https://<backend>/healthz` dengan `x-service-key` → `{"status":"ok","app":"peluit"}`.
- [ ] Dari GPU host: `curl $BACKEND_URL/healthz -H "x-service-key: ..."` untuk memastikan URL publik dan shared key benar.
- [ ] Proteksi branch `main` aktif; admin pertama sudah dibuat lewat [docs/admin-bootstrap.md](admin-bootstrap.md).
- [ ] LxPay sandbox diverifikasi dengan merchant; DOKU/iPaymu belum diimplementasi atau diverifikasi.
- [ ] Migrasi backend Hono, Durable Objects, dan deployment satu Worker/domain belum selesai.

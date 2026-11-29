# backend

API Peluit memakai Hono dan TypeScript, dengan Supabase sebagai database/auth/storage. Worker Cloudflare mengimpor entrypoint `src/worker.ts`; router frontend di `frontend/worker.ts` mengirim `/api/*` dan health endpoints ke API, sedangkan rute web dilayani OpenNext.

Untuk API lokal tanpa Durable Objects:

```powershell
Copy-Item .env.example .env
npm ci
npm run dev
npm run typecheck
npm test
```

Server Node lokal melayani API saja. Untuk menguji deployment Cloudflare dan WebSocket Durable Object, ikuti [`docs/deploy.md`](../docs/deploy.md) dan gunakan staging Cloudflare.

## Struktur

```text
src/
  worker.ts              entrypoint API Cloudflare Worker dan binding Supabase/DO
  server.ts              server Hono lokal untuk API non-realtime
  app.ts                 aplikasi Hono, error handling, CORS, dan modul API
  config/env.ts          validasi environment dengan zod
  core/                  auth/RBAC, adapter router kompatibilitas, realtime DO client
  modules/<modul>/       endpoint, service, schema, dan test per fitur
tests/                   test aplikasi dan adapter lokal
```

Modul API tetap didaftarkan melalui `modules/index.ts`. Tiap route menggunakan `WorkerApp` agar handler dan kontrak endpoint yang ada tetap digunakan saat runtime berpindah dari Fastify ke Hono.

## Menambah endpoint

1. Baca `modules/<modul>/README.md` dan skema terkait.
2. Tulis validasi di `schema.ts`, logika bisnis di `service.ts` (dengan test), lalu handler di `routes.ts`.
3. Pertahankan pemeriksaan role dengan `preHandler`; `requireRole()` tanpa argumen berarti semua akun login, dan admin tetap dicatat di `admin_audit_log`.
4. Perbarui daftar endpoint pada README modul.

Untuk deploy satu Worker, environment, secrets, dan Durable Object, lihat [`docs/deploy.md`](../docs/deploy.md).

Tiap `modules/<modul>/index.ts` mengekspor `create<Modul>Api(ctx)` (alias `create<Modul>Service`) untuk pemanggilan antar modul. Daftar fungsi lintas modul ada di `prompts/INTEGRATION.md`.

# frontend

Web Peluit. Next.js (App Router) + TypeScript, build/deploy Cloudflare Workers menggunakan OpenNext.

```bash
cp .env.example .env.local
npm install
npm run dev        # :3000
npm run typecheck
npm run build
npm run preview:cloudflare
```

Untuk deploy, pasang dependency lalu jalankan `npx wrangler login` dan `npm run deploy:cloudflare`. Variabel `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` harus tersedia ketika build dijalankan. Nilai `NEXT_PUBLIC_*` masuk ke bundle browser; jangan pernah menaruh service-role key atau secret di sana.

Worker frontend memakai konfigurasi `wrangler.jsonc`. API backend masih berjalan terpisah di Fastify/Heroku sampai migrasi backend ke Hono selesai.

## Struktur

```
src/
  app/                 route Next.js. Tipis: tiap page.tsx memanggil komponen modul
  components/          komponen bersama (sementara hanya ModuleStub)
  lib/                 milik bersama: api-client, supabase (auth saja), env
  modules/<modul>/     api.ts, types.ts, components/, README.md
```

## Aturan singkat

- Semua panggilan ke backend lewat `modules/<modul>/api.ts` (yang memakai `lib/api-client.ts`).
- Tidak ada aturan bisnis di sini. Menyembunyikan tombol sesuai role hanya soal tampilan.
- Supabase client dipakai untuk login dan upload lewat signed URL, bukan untuk membaca tabel.
- Halaman admin tinggal di modul pemiliknya (mis. `admin/fees` di modul `payments`).
- Modul `vip`: hanya `VipBadge`, `VipSubscribeButton`, `GenerateHighlightButton`, semuanya nonaktif "Coming soon".

Mengerjakan satu layar: ganti `ModuleStub` di `src/app/<route>/page.tsx` dengan komponen dari `src/modules/<modul>/components`.

Belum dipilih: library UI/styling. Putuskan berdua sebelum membangun layar pertama, lalu catat di `docs/proposal.md`.

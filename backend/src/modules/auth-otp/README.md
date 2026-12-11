# Modul auth-otp: OTP email untuk daftar & login

Kode OTP 6 digit dikirim via **Resend** untuk dua alur: daftar (`signup`) dan masuk (`login`). Menggantikan kewajiban password: pengguna cukup email.

| | |
| --- | --- |
| Pemilik | dev-a (Identitas, komunitas, dan admin) |
| Fase | 1 |
| Prefix API | `/api/v1/auth-otp` |
| Bergantung pada | tidak ada |
| Tabel | `auth_otp_codes` |
| Layanan luar | Resend (`RESEND_API_KEY`) |

## Endpoint

| Method | Path | Fungsi | Akses |
| --- | --- | --- | --- |
| POST | `/request` | Minta kode OTP dikirim ke email | publik |
| POST | `/verify` | Verifikasi kode; signup membuat akun, login memvalidasi | publik |

## Rate limit (anti-spam)

| Batas | Nilai | Error |
| --- | --- | --- |
| Cooldown antar kirim ke email sama | 60 detik | 429 `OTP_COOLDOWN` |
| Kirim per email per jam | 5 | 429 `OTP_LIMIT_EMAIL` |
| Kirim per IP per jam | 30 | 429 `OTP_LIMIT_IP` |
| Percobaan verifikasi per kode | 5 (termasuk yang benar), lalu kode hangus | 401 |
| `OTP_PEPPER` kosong/< 32 karakter saat `APP_ENV=production` | endpoint OTP nonaktif | 503 `OTP_NOT_CONFIGURED` |
| `RESEND_API_KEY` kosong saat `APP_ENV=production` | `/request` nonaktif (kode tidak ditulis ke log) | 503 `OTP_NOT_CONFIGURED` |

Baris `auth_otp_codes` **tidak dihapus** saat kode habis percobaan atau diganti kode baru: semua batas kirim di atas menghitung baris di tabel ini. Kode lama dihanguskan dengan UPDATE (`consumed_at` dan `expires_at` = waktu permintaan baru), sehingga siklus "minta kode → 5 tebakan salah → minta lagi" tetap kena cooldown dan batas 5 kirim per email per jam (maksimal 25 tebakan per email per jam per purpose).

Verifikasi memakai perbandingan constant-time. Kode disimpan sebagai hash (SHA-256 dengan pepper `OTP_PEPPER`), email juga di-hash untuk penghitungan IP. Tanpa policy RLS: hanya service role yang boleh menyentuh tabel.

Percobaan verifikasi dipesan secara atomik lewat RPC `auth_otp_reserve_attempt(p_code_id, p_max_attempts)` (migrasi `20261205090000_auth_otp_atomic_attempts.sql`) **sebelum** hash dibandingkan, sehingga request paralel tidak bisa melewati batas 5. Penandaan terpakai memakai UPDATE bersyarat `consumed_at is null ... returning`, jadi satu kode hanya bisa dipakai sekali. Di luar production, `OTP_PEPPER` kosong jatuh ke potongan service-role key dengan satu peringatan di log.

## Cara kerja

1. `POST /request {email, purpose}` → kode 6 digit dibuat, disimpan hash-nya, dikirim via Resend. Satu kode aktif per (email, purpose); kode lama dihanguskan (UPDATE, bukan DELETE) saat permintaan baru.
2. `POST /verify {email, purpose, code}` → pesan satu percobaan (atomik; menolak kode kedaluwarsa (5 menit), terpakai, atau batas habis), lalu cek hash, lalu tandai terpakai secara atomik.
   - `purpose=signup`: akun Supabase dibuat (`email_confirm: true`). Email sudah terdaftar → 409 `EMAIL_TAKEN`.
   - `purpose=login`: email harus sudah terdaftar; kegagalan membuat sesi → 500 `SESSION_FAILED`.

## Alur frontend

- Daftar: isi email → `/request` → isi kode → `/verify` → akun dibuat → login OTP.
- Masuk: isi email → `/request` → isi kode → `/verify` → frontend menukar sesi via `supabase.auth.signInWithOtp` (Supabase mengirim email sesinya sendiri) atau token dari backend.

> Catatan sesi: `/verify` login saat ini hanya memvalidasi OTP. Sesuai konvensi repo, pembuatan sesi frontend tetap lewat Supabase Auth; integrasi penuh ditandai `TODO(integration)` di service.ts.

## Checklist

- [x] Migrasi tabel `auth_otp_codes`
- [x] Env `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `OTP_PEPPER` di env.ts, .env.example, app.json
- [x] Service request/verify dengan rate limit bertingkat
- [x] Kirim email via Resend (fallback: kode ke log di dev)
- [ ] Integrasi sesi frontend penuh (magic link / token)
- [ ] Template HTML email final + domain pengirim terverifikasi di Resend

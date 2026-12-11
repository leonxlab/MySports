# Modul realtime: Tiket WebSocket

Menerbitkan tiket WebSocket berumur pendek supaya token login Supabase tidak lagi dikirim di URL (`?token=` dulu bisa tercatat di log proxy/CDN, audit B8).

| | |
| --- | --- |
| Fase | 1 (infrastruktur bersama) |
| Prefix API | `/api/v1/realtime` |
| Bergantung pada | `core/realtime.ts` (`hashRealtimeTicket`, `liveRoute`) |
| Tabel | `realtime_tickets`; fungsi `realtime_ticket_issue`, `realtime_ticket_consume` (`20261205090100_realtime_tickets.sql`). Batas penerbitan memakai `core/rate-limit.ts` (`core_rate_limits`, `20261205090200_core_rate_limits.sql`) |

## Endpoint

| Method | Path | Fungsi | Akses | Request | Respons |
| --- | --- | --- | --- | --- | --- |
| POST | `/tickets` | Terbitkan tiket sekali pakai untuk satu kanal, berlaku 60 detik | login | `{ channel }`, `match:<uuid>` atau `devices:<uuid>` | `201 { ticket, expiresAt }` |

Kode error khusus: `VALIDATION_ERROR` (400, format kanal salah), `PROFILE_REQUIRED` (409, akun belum punya profil), `TOO_MANY_REQUESTS` (429, lebih dari 60 tiket per menit per user; pesan menyebut lama tunggu).

## Alur

1. Klien: `POST /api/v1/realtime/tickets { channel: "match:<id>" }` dengan header `Authorization`.
2. Klien membuka `wss://.../api/v1/match/<id>/live?ticket=<ticket>` dalam 60 detik.
3. `liveRoute` (core/realtime.ts) memanggil `realtime_ticket_consume(sha256(ticket), channelOf(params))`:
   tiket harus belum dipakai, belum kedaluwarsa, dan kanalnya persis sama. Gagal: tutup `4401`.
4. Role user dimuat (`resolveUserById`), lalu `options.authorize` rute dijalankan. Ditolak: tutup `4403`.
5. Setiap sambung ulang meminta tiket baru (frontend: `frontend/src/lib/realtime.ts`).

Aturan:
- Penerbitan hanya mengecek login dan format kanal. Hak akses kanal dicek sekali saat connect, dengan data terbaru.
- Yang disimpan hanya `sha256(ticket)`. Tiket polos hanya ada di respons ke pemohon dan di URL WS (sekali pakai, 60 detik).
- Baris kedaluwarsa lebih dari 1 jam dihapus saat penerbitan (maksimal 500 baris per panggilan).
- Penerbitan dibatasi 60 tiket per menit per user (scope `realtime:ticket`, dicek atomik sebelum insert, fail-closed bila database error), supaya satu akun tidak bisa membengkakkan `realtime_tickets`. Frontend menganggap 429 sementara dan mencoba lagi dengan backoff.
- `?token=` tidak didukung lagi di rute WS mana pun.

## Untuk modul lain

- `createRealtimeApi(ctx).issueTicket(userId, channel)`: terbitkan tiket (biasanya cukup lewat endpoint).
- Rute WS baru: pakai `liveRoute(app, path, channelOf, { authorize })` dari `core/realtime.ts`, dan tambahkan prefiks kanalnya ke `REALTIME_CHANNEL_PATTERN` (schema.ts) serta check constraint `realtime_tickets.channel` (lewat migrasi baru).

## Asumsi dan keputusan yang belum final

- Akun tanpa baris `profiles` mendapat `PROFILE_REQUIRED`; frontend tetap memakai polling.

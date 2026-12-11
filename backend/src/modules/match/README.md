# Modul match: Setting match dan control menu

Setting match per cabang (mode, waktu, jumlah pemain, time out, hydration break, jeda, dan babak/kuarter), nilai bawaan yang bisa diedit, dan kontrol jalannya match (timer, pause). Update langsung lewat WebSocket.

| | |
| --- | --- |
| Pemilik | Jonathan (Open play end-to-end) |
| Fase | 2 |
| Prefix API | `/api/v1/match` |
| Bergantung pada | bracket (`getBracketMatch`); dibaca saja: `open_plays`, `open_play_participants`, `device_sessions`, `session_devices` (cek akses) |
| Tabel | `matches` |

## Endpoint

| Method | Path | Fungsi | Akses | Status |
| --- | --- | --- | --- | --- |
| GET | `/defaults/:sport` | Nilai bawaan aturan per cabang | coach | jadi |
| POST | `/` | Buat match dari bracket match atau manual | coach | jadi |
| GET | `/:id` | Detail dan status match | login, yang berhak melihat (lihat Akses lihat) | jadi |
| PATCH | `/:id/settings` | Edit setting (hanya sebelum mulai) | login, pemilik | jadi |
| POST | `/:id/start` | Mulai | coach, pemilik | jadi |
| POST | `/:id/pause` | Pause | coach, pemilik | jadi |
| POST | `/:id/resume` | Lanjut | coach, pemilik | jadi |
| POST | `/:id/finish` | Selesai | coach, pemilik | jadi |
| POST | `/:id/timeout` | Time out (memakai jatah) | coach, pemilik | jadi |
| POST | `/:id/hydration` | Hydration break (memakai jatah) | coach, pemilik | jadi |
| WS | `/:id/live?ticket=` | Timer dan skor langsung | tiket sekali pakai + yang berhak melihat | jadi |

"Pemilik" = pembuat match. Admin boleh mengontrol semua match.

### Akses lihat (`canViewMatch`, audit B3)

Dipakai `GET /:id`, WebSocket `/:id/live`, dan endpoint baca scoring (`GET /scoring/:matchId`, `GET /scoring/:matchId/stats`). Boleh melihat:

- admin dan pembuat match (`matches.created_by`);
- Coach open play di balik bracket match (`matches.bracket_match_id` → bracket → `open_plays.coach_id`);
- pemain di bracket match itu (`home_players` / `away_players`);
- peserta open play itu dengan status `confirmed` (belum bayar tidak);
- user yang memegang device di sesi device untuk match ini (`session_devices` ⨝ `device_sessions.match_id`).

Match manual (tanpa bracket) hanya punya pembuat, admin, dan pemegang device. HTTP: `404 MATCH_NOT_FOUND` bila match tidak ada, `403 FORBIDDEN` bila tidak berhak. WebSocket: tiket dari `POST /api/v1/realtime/tickets { channel: "match:<id>" }`; tiket tidak sah 4401, tidak berhak (atau match tidak ada) 4403 dan klien berhenti menyambung ulang.

Kode error: `MATCH_NOT_FOUND` (404), `FORBIDDEN` (403), `MATCH_INVALID_TRANSITION` dan `MATCH_NO_*_LEFT` (409, dari `rules.ts`), `MATCH_CONFLICT` (409), `MATCH_ALREADY_STARTED` (409), `MATCH_ALREADY_EXISTS` (409), `MATCH_SPORT_MISMATCH` (400).

## Aturan

- **Status**: `scheduled` → `running` ⇄ `paused` → `finished`; `cancelled` dari status mana pun yang belum selesai. Aturannya murni di `rules.ts` (`applyAction`) dan diuji tanpa database.
- **Timer dihitung server.** Yang disimpan hanya `elapsed_seconds` (akumulasi sampai jeda terakhir) dan `runtime.resumedAt`. Waktu berjalan = `elapsed_seconds` + (sekarang − `resumedAt`) saat `running`. Klien memakai `elapsedSeconds` dan `serverTime` dari respons atau pesan WS lalu menghitung sendiri per detik; jam perangkat tidak ikut menentukan.
- **Aksi serentak aman**: setiap perubahan memakai `UPDATE ... WHERE status = <status lama>`. Dua time out bersamaan tidak bisa memakai satu jatah dua kali; yang kalah dapat `409 MATCH_CONFLICT`.
- **Setting** disimpan penuh di `matches.settings` saat dibuat (nilai bawaan cabang + penimpa Coach). Edit hanya boleh saat `scheduled`. Penghitung (`runtime`) ada di kolom terpisah supaya edit setting tidak bisa meresetnya.
- Basket memakai bawaan 4 kuarter × 10 menit dan futsal 2 babak × 20 menit. `periods` tersimpan di JSON `settings` yang sudah ada; timer controller menampilkan sisa waktu periode aktif.
- **Satu bracket match = satu match** (indeks unik parsial). Membuat match dari bracket match mensyaratkan pembuatnya pemilik open play-nya (atau admin).
- Setiap perubahan disiarkan ke kanal `match:<id>` berupa `{ type: "match", match: <MatchView> }`.

## Untuk modul lain

`createMatchApi(ctx).getMatchSettings(id)` mengembalikan `{ id, sport, bracketMatchId, createdBy, status, settings }`. Modul scoring membaca aturan skor dari `settings.rules`.

- `canViewMatch(user, id)`: `true`/`false` (match tidak ada = `false`); galat database dilempar.
- `assertCanViewMatch(user, id)`: lempar `404 MATCH_NOT_FOUND` / `403 FORBIDDEN`. Dipakai scoring untuk endpoint baca.

## TODO(decision)

- **Angka bawaan per cabang** (durasi, jumlah pemain, jatah dan lama time out, hydration, jeda) adalah placeholder di `rules.ts` (`DEFAULT_SETTINGS`). Proposal hanya menyebut parameternya. Ganti di satu tempat itu setelah tim memutuskan.
- Match yang lewat dari `durationMinutes` belum selesai otomatis; Coach menekan selesai sendiri.
- Penonton umum (bukan peserta) belum bisa melihat match. Bila nanti ada mode "tonton publik", tambahkan di `canViewMatch`.

## Checklist

- [x] Migrasi: `20261108000800_match.sql` (kerangka) + `20261109000400_match_runtime.sql` (kolom `runtime`, indeks unik)
- [x] `schema.ts`, `rules.ts`, `service.ts`, `routes.ts`, test
- [ ] Migrasi dijalankan ke database sungguhan (belum diuji di sesi ini)
- [ ] Frontend: `frontend/src/modules/match`
- [ ] Status di `MODULES.md` diubah

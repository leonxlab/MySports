# Modul scoring: Skor dan statistik

Menerima kejadian skor dari AI (status suggested) dan dari Coach (manual), menghitung poin per cabang di rules/, dan menyajikan statistik. AI tidak menghitung skor sendiri.

| | |
| --- | --- |
| Pemilik | dev-c (Skor, device, dan AI olahraga tim) |
| Fase | 2 |
| Prefix API | `/api/v1/scoring` |
| Bergantung pada | match (`getMatchSettings`), bracket (`getBracketMatch`), accounts (`getProfileSummaries`) |
| Tabel | `score_events`, `fouls`, `player_match_stats`, `score_versions` (tulis); `matches` (baca saja) |

## Endpoint

Coach = pembuat match (`matches.created_by`); admin lolos semua cek. "Boleh melihat" = `canViewMatch` modul match (admin, pembuat, Coach open play, pemain bracket match, peserta open play `confirmed`, pemegang device sesi match; lihat `match/README.md`).

| Method | Path | Fungsi | Akses | Request | Respons |
| --- | --- | --- | --- | --- | --- |
| GET | `/users/:userId/stats` | Statistik pemain per cabang | login | - | `UserSportStats[]` |
| GET | `/:matchId` | Papan skor dan antrean usulan AI | login, boleh melihat | - | `Scoreboard` |
| GET | `/:matchId/stats` | Statistik match per pemain | login, boleh melihat | - | `MatchStats` |
| POST | `/:matchId/reset` | Reset skor aktif tanpa menghapus jejak kejadian | coach | - | `Scoreboard` |
| POST | `/:matchId/events` | Input skor manual (langsung `confirmed`), idempoten lewat `clientEventId` | coach | `{ kind, team, points?, scorerId?, action?, occurredAtMs?, clientEventId? }` | 201 `Scoreboard & { replayed: boolean }` (`replayed: true` = `clientEventId` sudah tersimpan, tidak ada poin baru) |
| POST | `/:matchId/fouls` | Catat pelanggaran | coach | `{ playerId, kind? }` | 201 `Foul` |
| PUT | `/:matchId/players/:playerId/points` | Isi atau koreksi poin peserta (menimpa jumlah dari kejadian) | coach | `{ points, stats? }` | `MatchStats` |
| PATCH | `/events/:eventId` | Konfirmasi usulan AI atau koreksi kejadian | coach | `{ action: "confirm" \| "correct", team?, points?, scorerId? }` | `Scoreboard` |
| DELETE | `/events/:eventId` | Batalkan kejadian skor (`voided`) | coach | - | `Scoreboard` |

`GET /users/:userId/stats` sengaja tetap terbuka untuk semua yang login: dipakai halaman profil dan hanya berisi agregat per cabang (tanpa detail match atau lawan). Bila profil nanti bisa privat, cek ditambahkan di sini.

Kode error khusus:

| Kode | Status | Arti |
| --- | --- | --- |
| `FORBIDDEN` | 403 | Bukan Coach match ini (tulis) atau tidak boleh melihat match (baca) |
| `MATCH_NOT_FOUND` | 404 | Match tidak ada |
| `MATCH_CLOSED` | 409 | Match `finished` atau `cancelled`: skor, koreksi, pembatalan, reset, poin pemain, dan pelanggaran ditolak |
| `SCORE_CONFLICT` | 409 | Skor terus diubah perangkat lain; gagal setelah 3 percobaan. Muat ulang lalu coba lagi |
| `CLIENT_EVENT_ID_REUSED` | 409 | `clientEventId` yang sama dipakai untuk input dengan isi berbeda: `kind`, `team`, `points`, `scorerId`, atau `action` (bug klien) |
| `PLAYER_NOT_IN_MATCH` | 400 | Pemain untuk poin/pelanggaran bukan peserta bracket match |
| `EVENT_NOT_ALLOWED` | 400 | Kejadian tidak berlaku untuk cabang |
| `MATCH_FINISHED` | 409 | Skor sudah final menurut aturan cabang (berbeda dengan `MATCH_CLOSED` = status match) |
| `TEAM_REQUIRED` | 400 | Pilih tim pencetak |
| `POINTS_REQUIRED` | 400 | Basket dari AI wajib memilih 2/3 |
| `POINTS_NOT_ALLOWED` | 400 | Poin hanya bisa dipilih untuk basket |
| `SCORER_NOT_IN_TEAM` | 400 | Pencetak bukan anggota tim itu |
| `EVENT_NOT_SUGGESTED` | 409 | Hanya usulan AI yang bisa dikonfirmasi |
| `EVENT_VOIDED` | 409 | Kejadian sudah dibatalkan |
| `SCORE_EVENT_NOT_FOUND` | 404 | Kejadian tidak ada |

## Integritas skor (audit B4, B5, B11)

- **Idempotensi.** Klien mengirim `clientEventId` (UUID) satu per aksi pengguna dan memakainya lagi saat mengulang aksi yang sama (frontend: `modules/scoring/actionIds.ts`). Request ulang dengan id yang sudah tersimpan dibalas papan skor terkini dengan `replayed: true` tanpa menambah poin, termasuk bila match sudah ditutup sesudahnya. Klien WAJIB menampilkan bahwa tap itu tidak menambah poin: klien tidak bisa membedakan "ulangi aksi yang gagal" dari "poin baru yang isinya sama", jadi tanpa pesan poin baru bisa hilang diam-diam. "Isi sama" = `kind`, `team`, `points`, `scorerId`, `action` (sama dengan `manualActionKey` di frontend). Cadangannya indeks unik `(match_id, client_event_id)`; pelanggaran unik (23505) dari request kembar yang bersamaan juga dibalas sebagai duplikat, setelah isi baris yang tersimpan dicocokkan (beda isi = `CLIENT_EVENT_ID_REUSED`).
- **Konkurensi.** Tiap mutasi skor terhitung (input manual, konfirmasi/koreksi, pembatalan, reset) membaca versi skor (`score_versions`, tanpa baris = 0) SEBELUM kejadian, memvalidasi dengan `rules/`, lalu memanggil fungsi SQL (`scoring_add_event`, `scoring_update_event`, `scoring_reset_events`) yang dalam satu transaksi memeriksa status match, menaikkan versi hanya bila belum bergeser, dan menerapkan perubahan. Bila versi bergeser: muat ulang dan validasi ulang, maksimal 3 kali, lalu `409 SCORE_CONFLICT`.
- **Versi di tabel milik scoring**, bukan `matches.score_version`: `matches` milik modul match dan barisnya sudah dikunci kontrol timer; tabel terpisah menjaga kepemilikan modul dan menghindari kunci bersama antara tombol skor dan tombol timer.
- **Match ditutup.** `finished`/`cancelled` → `409 MATCH_CLOSED`, dicek di service dan lagi di fungsi SQL (`scoring_lock_open_match`: `FOR SHARE` pada baris match, dalam transaksi yang sama dengan penulisan) supaya finish/cancel yang bersamaan tidak bisa diselipi perubahan. Berlaku untuk kejadian skor (`scoring_add_event`, `scoring_update_event`, `scoring_reset_events`) dan juga pelanggaran serta poin pemain (`scoring_add_foul`, `scoring_set_player_points`; keduanya tidak memakai versi skor karena tidak mengubah skor terhitung). `scheduled`, `running`, `paused` tetap boleh (controller menampilkan input skor untuk ketiganya). Belum ada alur koreksi pasca-match; bila dibutuhkan, harus jadi endpoint terpisah yang dicatat di audit admin.
- **Peserta.** `setPlayerPoints` dan `addFoul` mewajibkan pemain ada di `home`/`away` bracket match (`400 PLAYER_NOT_IN_MATCH`). Match manual tanpa bracket belum punya daftar pemain, jadi tetap menerima user mana pun yang ada di `profiles` (perilaku lama).
- Usulan AI (`ingestSuggestedEvents`) tidak mengubah skor terhitung, jadi tidak memakai versi dan tetap diterima setelah match ditutup (hanya masuk antrean usulan, yang tidak bisa dikonfirmasi lagi).

Siaran WebSocket kanal `match:{id}`: `{ type: "score", scoreboard }`, `{ type: "suggestions", suggestions }`, `{ type: "stats", stats }`, `{ type: "foul", foul }`.

## Untuk modul lain (`createScoringApi(ctx)`)

- `ingestSuggestedEvents(events)`: dipanggil devices. Simpan `basket_made`, `goal`, `ball_landed` sebagai `suggested`, idempoten lewat `event_key` (= `event_id`). Hasil per event: `stored`, `duplicate`, atau `skipped` dengan alasan (`NO_MATCH`, `NOT_SCORING`, `KIND_NOT_ALLOWED`, `MATCH_NOT_FOUND`).
- `getScoreSnapshot(matchId)`: papan skor untuk match dan devices.

## Aturan skor (`rules/`)

Fungsi murni, skor selalu dihitung ulang dengan memutar ulang kejadian `confirmed`/`corrected`. Nilai bawaan bisa ditimpa Coach lewat `matches.settings.rules` (kunci yang tidak dikenal diabaikan).

| Cabang | Kejadian | Nilai bawaan (`settings.rules`) |
| --- | --- | --- |
| Basket | `basket_made` 1/2/3 poin | `targetPoints: null` (selesai oleh waktu) |
| Futsal | `goal` | `targetGoals: null` |
| Badminton | `point` (rally) | `pointsPerGame: 21, winBy: 2, cap: 30, gamesToWin: 2` |
| Tennis, padel | `point` | `gamesPerSet: 6, setsToWin: 2, tiebreakAt: 6, tiebreakPoints: 7, noAd: false` |

## Asumsi dan keputusan yang belum final

- `TODO(decision)`: struktur game/set badminton, tennis, padel. Memakai aturan resmi BWF/ITF sebagai bawaan yang bisa diganti.
- `TODO(decision)`: pembeda basket 2/3 poin (#10). Usulan AI basket disimpan dengan `points_unconfirmed`; Coach wajib memilih 2 atau 3 saat konfirmasi.
- `TODO(decision)`: tim pencetak dari warna baju. Sementara dibaca dari `settings.rules.teamColors = { home, away }` bila diisi; selain itu tim kosong dan Coach memilih.
- `TODO(decision)`: `ball_landed` ke tim: jatuh di dalam sisi S = poin untuk lawan S; di luar dekat sisi S = poin untuk S.
- `TODO(decision)`: memadukan skor manual dengan hasil AI yang menyusul (#4). Sekarang urutan masuk (`created_at`); `source`, `status`, `occurred_at_ms` disimpan untuk kebijakan nanti.
- `TODO(decision)`: kejadian AI tennis dan padel (#11). Sementara sama dengan badminton (`ball_landed`).
- Konfirmasi usulan AI (memilih tim atau 2/3) tetap `confirmed`; `corrected` hanya bila Coach memakai `action: "correct"`.

## Checklist

- [x] Migrasi: `20261112090000_scoring_suggestions_and_stats.sql` (tim boleh kosong untuk usulan, indeks statistik)
- [x] Migrasi: `20261205090300_scoring_idempotency_and_version.sql` (`client_event_id`, `score_versions`, fungsi `scoring_*` termasuk `scoring_add_foul`/`scoring_set_player_points`; dijalankan di PGlite dengan tabel tiruan, belum di Supabase sungguhan)
- [x] `schema.ts` untuk input
- [x] `rules/` dan `service.ts` dengan test (`rules.test.ts`, `service.test.ts`)
- [x] `routes.ts` (tidak ada `todo(...)` tersisa)
- [x] Frontend: `/match/[id]/result`, `/stats`, komponen `ScorerPicker`, `ManualActionPanel`, `FoulPanel`, `SuggestionQueue`
- [x] `npx tsc --noEmit` dan `npx vitest run` (backend), `npx tsc --noEmit` dan `npm test` (frontend) dijalankan untuk perbaikan B3/B4/B5/B11 (2026-12-06)
- [ ] `npm run build` frontend (OpenNext) belum dijalankan untuk perubahan ini
- [ ] `supabase db reset` untuk migrasi belum dijalankan
- [x] Komponen control menu dipasang di `coach/match/[id]` (`CoachScoringPanel` di modul match)

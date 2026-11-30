# Modul equipment: Sewa alat

Rekomendasi dan sewa alat dari Coach atau user terdekat. Di proposal statusnya 'dipikirkan nanti', jadi kerangka saja sampai Fase 4.

| | |
| --- | --- |
| Pemilik | dev-b (Open play end-to-end) |
| Fase | 4 |
| Prefix API | `/api/v1/equipment` |
| Bergantung pada | accounts, notifications |
| Tabel | `equipment_items`, `equipment_rentals`, `equipment_requests` |

## Endpoint

Endpoint penawaran dan permintaan pinjam aktif. Checkout pembayaran belum dihubungkan.

| Method | Path | Fungsi | Akses |
| --- | --- | --- | --- |
| GET | `/` | Cari alat terdekat (rekomendasi alat milik Coach lebih dulu) | login |
| GET | `/:id` | Detail alat | login |
| POST | `/` | Buat penawaran atau permintaan alat | login |
| PATCH | `/:id` | Ubah data alat | login |
| POST | `/:id/rent` | Minta meminjam alat yang ditawarkan | login |
| PATCH | `/:id/requests/:requestId` | Setujui atau tolak permintaan pinjam sebagai pemilik | login |

`GET /` menerima `kind`, `sport`, `mine` (`true` untuk postingan sendiri), dan `limit`.
Permintaan pinjam berstatus `pending` sampai pemilik menyetujui atau menolaknya. Pengajuan dan
permintaan pinjam mengirim notifikasi kepada admin atau pemilik terkait.

## Checklist

- [x] Migrasi workflow penawaran dan permintaan pinjam
- [x] `schema.ts`, `service.ts`, dan `routes.ts`
- [x] Notifikasi penawaran dan permintaan pinjam
- [ ] Frontend terhubung ke API
- [ ] Checkout dan rekonsiliasi pembayaran
- [ ] README ini diperbarui, status di `MODULES.md` diubah

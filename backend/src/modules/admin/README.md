# Modul admin: Dasbor admin dan audit log

Dasbor ringkasan dan audit log tindakan admin. Layar persetujuan, biaya, moderasi, dan anti-cheat tinggal di modul pemiliknya. Admin tampil sebagai user biasa bagi pengguna lain.

|                 |                                                   |
| --------------- | ------------------------------------------------- |
| Pemilik         | dev-a (Identitas, komunitas, dan admin)           |
| Fase            | 1                                                 |
| Prefix API      | `/api/v1/admin`                                   |
| Bergantung pada | role-requests, venues, payments, community, level |
| Tabel           | `admin_audit_log`                                 |

## Endpoint

Ringkasan mengambil jumlah pengajuan role, venue, verifikasi profil, dan laporan komunitas dari API
modul pemiliknya. Hitungan flag anti-cheat belum tersedia.

| Method | Path         | Fungsi                                                                 | Akses |
| ------ | ------------ | ---------------------------------------------------------------------- | ----- |
| GET    | `/overview`  | Jumlah pengajuan role, lapangan, verifikasi, dan laporan yang menunggu | admin |
| GET    | `/audit-log` | Log tindakan admin dengan filter admin/tanggal dan cursor pagination   | admin |

## Checklist

- [x] Migrasi audit log dan indeks pagination
- [x] `schema.ts`, `service.ts`, dan validasi input
- [x] `routes.ts` dan pemeriksaan akses admin
- [x] Frontend dasbor dan audit log
- [ ] Tes service, pagination, dan pencatatan audit
- [x] Integrasi ringkasan role-requests, venues, verifikasi, dan laporan komunitas
- [ ] Integrasi hitungan flag anti-cheat

Audit log mencatat endpoint ber-role yang berhasil mengubah data melalui hook auth. Permintaan
GET dan permintaan gagal tidak dicatat.

# Frontend modul vip

Backend: `backend/src/modules/vip/README.md`. Hanya tampilan "Coming soon", tanpa aturan bisnis, API,
atau alur pembayaran. Tidak ada harga yang ditampilkan sampai keputusan produk dibuat.

Halaman dan komponen:

- `/vip` (`VipPage`): halaman Langganan VIP berstatus Segera hadir. Berisi rencana fitur, paket
  Gratis vs VIP, tabel perbandingan, dan FAQ. Tombol langganan selalu nonaktif.
- `VipSubscribeButton`: varian `link` (default) mengarah ke `/vip` dan dipasang di profil sendiri;
  varian `hero`/`block` berupa tombol nonaktif berlabel Coming soon.
- `VipPromoCard`: kartu promo di panel kanan beranda.
- `VipBadge`: hanya dirender bila pemilik profil memiliki status VIP.
- `GenerateHighlightButton`: tombol nonaktif berlabel VIP · Segera, dipasang pada halaman hasil match.

Navigasi: tautan "VIP" di topbar desktop dan "Langganan VIP" di menu utilitas.

Belum ada API untuk mengetahui status VIP. Integrasi profil mengirim `isVip={false}` sampai modul
accounts menyediakan status tersebut.

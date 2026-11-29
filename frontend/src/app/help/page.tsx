import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageShell } from "@/components/PublicPageShell";
import styles from "@/components/PublicPageShell.module.css";

export const metadata: Metadata = {
  title: "Petunjuk Penggunaan | Peluit",
  description: "Panduan menggunakan akun, open play, lapangan, kamera, dan komunitas Peluit.",
};

export default function HelpPage() {
  return (
    <PublicPageShell>
      <main className={styles.main}>
        <h1>Petunjuk Penggunaan</h1>
        <p className={styles.intro}>Mulai menggunakan Peluit sesuai role Anda.</p>

        <section className={styles.section}>
          <h2>1. Buat akun dan lengkapi profil</h2>
          <ol>
            <li>
              Masuk melalui Google atau pilih login/daftar dengan kode email di halaman{" "}
              <Link href="/login">Login</Link>.
            </li>
            <li>
              Lengkapi nama, usia bila ingin, pengalaman olahraga, dan foto melalui halaman{" "}
              <Link href="/profile">Profil</Link>.
            </li>
            <li>
              Gunakan <Link href="/explore">Jelajahi</Link> atau{" "}
              <Link href="/open-play">Open play</Link> untuk menemukan aktivitas.
            </li>
          </ol>
        </section>

        <section className={styles.section}>
          <h2>2. User: ikut open play atau cari lapangan</h2>
          <ol>
            <li>
              Pilih open play atau lapangan, lalu periksa jadwal, harga, lokasi, dan ketentuan.
            </li>
            <li>
              Ikuti checkout dan bayar sesuai instruksi yang tampil. Status yang masih pending perlu
              dicek kembali; halaman redirect bukan bukti pembayaran berhasil.
            </li>
            <li>
              Booking dan saldo dapat dilihat melalui <Link href="/bookings">Booking saya</Link> dan{" "}
              <Link href="/wallet">Wallet</Link>.
            </li>
          </ol>
        </section>

        <section className={styles.section}>
          <h2>3. Coach: ajukan role, buat aktivitas, dan jalankan match</h2>
          <ol>
            <li>
              Ajukan role melalui <Link href="/apply/coach">pengajuan Coach</Link> dan tunggu
              persetujuan Admin.
            </li>
            <li>
              Setelah disetujui, buat open play dari halaman{" "}
              <Link href="/coach/open-play/new">Buat Open Play</Link>, lalu atur peserta dan jadwal.
            </li>
            <li>
              Untuk menggunakan kamera, buat sesi dari halaman{" "}
              <Link href="/coach/session/new">Sesi perangkat</Link>, pasangkan kamera/controller
              memakai kode, lalu minta persetujuan peserta sebelum merekam.
            </li>
            <li>
              Beri izin kamera pada browser dan ikuti petunjuk kalibrasi. Segmen video dikirim untuk
              diproses saat jaringan tersedia. Periksa dan konfirmasi event yang diusulkan AI; input
              skor manual tetap tersedia.
            </li>
          </ol>
        </section>

        <section className={styles.section}>
          <h2>4. Owner Lapangan: daftarkan lapangan</h2>
          <ol>
            <li>
              Ajukan role Owner Lapangan dari halaman{" "}
              <Link href="/apply/owner">pengajuan Owner</Link>.
            </li>
            <li>
              Setelah role disetujui, daftarkan lapangan dan kelola jadwal serta harga melalui{" "}
              <Link href="/owner/venues">Lapangan saya</Link>.
            </li>
          </ol>
        </section>

        <section className={styles.section}>
          <h2>5. Komunitas dan keamanan</h2>
          <p>
            Anda dapat membaca dan membuat diskusi di <Link href="/community">Komunitas</Link>.
            Jangan mengunggah media tanpa hak atau persetujuan orang yang terlihat. Gunakan fitur
            laporan untuk meminta moderator meninjau konten.
          </p>
        </section>

        <section className={styles.section}>
          <h2>6. Fitur yang perlu diperhatikan</h2>
          <ul>
            <li>
              Hasil YOLO bergantung pada cabang olahraga, kamera, kalibrasi, dan koneksi. Hasilnya
              hanya usulan untuk Coach, bukan keputusan otomatis yang selalu benar.
            </li>
            <li>
              Perekaman membuat segmen video sementara untuk pemrosesan. Pastikan persetujuan semua
              peserta sebelum sesi dimulai.
            </li>
            <li>
              VIP belum aktif. Beberapa alur sewa alat dan deteksi olahraga masih dikembangkan.
            </li>
          </ul>
        </section>

        <aside className={styles.notice}>
          Butuh bantuan akun, booking, atau pembayaran? Email{" "}
          <a href="mailto:support@leonxlab.com">support@leonxlab.com</a>. Untuk pertanyaan tentang
          kebijakan atau perusahaan, hubungi{" "}
          <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>.
        </aside>
      </main>
    </PublicPageShell>
  );
}

import type { Metadata } from "next";
import { PublicPageShell } from "@/components/PublicPageShell";
import styles from "@/components/PublicPageShell.module.css";

export const metadata: Metadata = {
  title: "Kebijakan Privasi | Peluit",
  description: "Cara Peluit mengumpulkan, menggunakan, dan melindungi data pengguna.",
};

export default function PrivacyPage() {
  return (
    <PublicPageShell>
      <main className={styles.main}>
        <h1>Kebijakan Privasi</h1>
        <p className={styles.intro}>
          Informasi tentang data yang digunakan Peluit dan pilihan Anda.
        </p>
        <p className={styles.updated}>Terakhir diperbarui: 29 November 2026</p>

        <section className={styles.section}>
          <h2>1. Tentang kebijakan ini</h2>
          <p>
            Layanan Peluit dibuat dan dikelola oleh tim sumpah easy banget. Kebijakan ini
            menjelaskan data yang diproses ketika Anda menggunakan akun, open play, lapangan,
            komunitas, pembayaran, dan fitur kamera Peluit. Hubungi{" "}
            <a href="mailto:company@leonxlab.com">company@leonxlab.com</a> untuk pertanyaan tentang
            kebijakan atau pengelolaan data.
          </p>
        </section>

        <section className={styles.section}>
          <h2>2. Data yang kami proses</h2>
          <ul>
            <li>
              Data akun: alamat email, identitas akun autentikasi, dan informasi login melalui
              Google atau kode email.
            </li>
            <li>
              Data profil dan role: nama tampilan, usia atau bio bila diisi, pengalaman olahraga,
              foto, galeri, serta pengajuan dan status role.
            </li>
            <li>
              Data penggunaan: open play, booking, match, skor, statistik, menit bermain, transaksi,
              saldo, dan riwayat tindakan yang diperlukan untuk menjalankan fitur.
            </li>
            <li>
              Konten komunitas: thread, balasan, media yang Anda unggah, laporan, dan tindakan
              moderasi.
            </li>
            <li>
              Data lokasi hanya jika Anda mengizinkan penggunaan lokasi untuk mencari lapangan atau
              aktivitas di sekitar Anda.
            </li>
            <li>
              Data device dan kamera: status pairing, kemampuan perangkat, persetujuan sesi,
              kalibrasi, serta segmen video yang diperlukan untuk pemrosesan AI.
            </li>
          </ul>
        </section>

        <section className={styles.section}>
          <h2>3. Tujuan penggunaan</h2>
          <p>
            Data digunakan untuk menyediakan akun dan profil, mengelola role, menemukan dan
            menjalankan aktivitas olahraga, memproses pembayaran, menampilkan komunitas,
            menghasilkan statistik, mencegah penyalahgunaan, serta menanggapi permintaan bantuan.
            Lokasi digunakan untuk hasil pencarian jarak dekat bila Anda memilih fitur tersebut.
          </p>
        </section>

        <section className={styles.section}>
          <h2>4. Kamera, video, dan pemrosesan AI</h2>
          <p>
            Kamera hanya digunakan saat Anda memulai sesi device dan memberikan izin kamera. Sebelum
            perekaman dimulai, persetujuan harus dicatat pada sesi. Pastikan semua orang yang tampak
            di kamera mengetahui dan menyetujui perekaman. Peluit mencatat persetujuan pada tingkat
            sesi, bukan catatan persetujuan terpisah untuk setiap peserta.
          </p>
          <p>
            Video direkam sebagai segmen sementara, diunggah ke Supabase Storage, lalu diambil oleh
            worker YOLO untuk menghasilkan usulan event olahraga. Setelah pemrosesan berhasil,
            segmen dihapus dari Storage. Segmen yang masih perlu dicoba ulang dipertahankan selama
            retry; setelah gagal permanen, worker juga mencoba menghapusnya. File lokal worker
            dibersihkan setelah pemrosesan.
          </p>
          <p>
            Hasil seperti skor, statistik, atau menit bermain disimpan sebagai data aplikasi dan
            tidak ikut terhapus bersama segmen video. Event AI adalah usulan; Coach dapat
            mengonfirmasi atau mengoreksinya.
          </p>
        </section>

        <section className={styles.section}>
          <h2>5. Penyedia layanan</h2>
          <p>
            Peluit menggunakan Supabase untuk autentikasi, database, dan penyimpanan file; Resend
            untuk email kode masuk; Google bila Anda memilih login Google; dan LxPay untuk
            pembayaran QRIS yang tersedia. Segmen video diproses oleh worker YOLO yang dioperasikan
            untuk layanan Peluit. Penyedia tersebut menerima data yang diperlukan untuk fungsi
            masing- masing.
          </p>
        </section>

        <section className={styles.section}>
          <h2>6. Konten yang dapat dilihat pengguna lain</h2>
          <p>
            Thread komunitas dapat diakses publik. Informasi profil dan konten lain ditampilkan
            sesuai fungsi serta role yang berlaku. Jangan mengunggah data pribadi orang lain atau
            materi yang tidak Anda miliki izinnya. Anda dapat menghapus item galeri sendiri melalui
            fitur profil; konten komunitas dapat dilaporkan untuk ditinjau moderator.
          </p>
        </section>

        <section className={styles.section}>
          <h2>7. Penyimpanan dan penghapusan data</h2>
          <p>
            Segmen video diperlakukan sebagai file sementara untuk inference, sesuai penjelasan di
            atas. Data akun, profil, transaksi, statistik, dan konten lain disimpan selama
            diperlukan untuk menyediakan layanan, menjaga keamanan, dan memenuhi kewajiban yang
            berlaku. Jangka waktu retensi spesifik untuk setiap jenis data belum dipublikasikan.
          </p>
          <p>
            Untuk meminta akses, koreksi, atau penghapusan data maupun akun, kirim permintaan ke{" "}
            <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>. Permintaan akan ditinjau
            dengan mempertimbangkan keamanan akun dan kewajiban penyimpanan yang berlaku.
          </p>
        </section>

        <section className={styles.section}>
          <h2>8. Keamanan dan perubahan</h2>
          <p>
            Kami menerapkan pembatasan akses dan kontrol teknis yang sesuai untuk melindungi data.
            Tidak ada sistem yang dapat menjamin keamanan absolut. Jika kebijakan ini berubah, versi
            terbaru akan ditampilkan di halaman ini.
          </p>
        </section>

        <aside className={styles.notice}>
          Untuk bantuan penggunaan, hubungi{" "}
          <a href="mailto:support@leonxlab.com">support@leonxlab.com</a>. Untuk pertanyaan privasi
          atau permintaan data, hubungi{" "}
          <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>.
        </aside>
      </main>
    </PublicPageShell>
  );
}

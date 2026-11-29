import type { Metadata } from "next";
import { PublicPageShell } from "@/components/PublicPageShell";
import styles from "@/components/PublicPageShell.module.css";

export const metadata: Metadata = {
  title: "Syarat dan Ketentuan | Peluit",
  description: "Syarat penggunaan akun, komunitas, aktivitas, dan pembayaran Peluit.",
};

export default function TermsPage() {
  return (
    <PublicPageShell>
      <main className={styles.main}>
        <h1>Syarat dan Ketentuan</h1>
        <p className={styles.intro}>Ketentuan dasar penggunaan layanan Peluit.</p>
        <p className={styles.updated}>Terakhir diperbarui: 29 November 2026</p>

        <section className={styles.section}>
          <h2>1. Persetujuan dan akun</h2>
          <p>
            Dengan membuat akun atau menggunakan Peluit, Anda menyetujui ketentuan ini. Berikan
            informasi yang benar, jaga keamanan akses akun, dan segera hubungi kami bila menduga
            akun digunakan tanpa izin. Jika Anda belum memiliki kapasitas hukum untuk menyetujui
            ketentuan, mintalah persetujuan wali sesuai aturan yang berlaku.
          </p>
        </section>

        <section className={styles.section}>
          <h2>2. Role dan penggunaan layanan</h2>
          <p>
            Akun dapat memiliki role User, Coach, atau Owner Lapangan. Role Coach dan Owner Lapangan
            memerlukan pengajuan dan persetujuan Admin. Informasi dan dokumen pengajuan harus benar
            serta hanya boleh memuat materi yang Anda berhak bagikan. Admin dapat meninjau,
            menyetujui, menolak, atau mencabut role jika informasi tidak benar atau layanan
            disalahgunakan.
          </p>
        </section>

        <section className={styles.section}>
          <h2>3. Konten dan perilaku</h2>
          <p>
            Anda bertanggung jawab atas konten yang diunggah dan harus memiliki hak atau izin yang
            diperlukan, termasuk izin dari orang yang terlihat atau terdengar di media. Dilarang
            mengunggah konten ilegal, menyesatkan, melecehkan, mengancam, melanggar privasi, atau
            melanggar hak orang lain. Konten dapat dilaporkan, disembunyikan, atau dihapus sesuai
            proses moderasi.
          </p>
        </section>

        <section className={styles.section}>
          <h2>4. Kamera dan hasil AI</h2>
          <p>
            Sebelum sesi kamera dimulai, persetujuan harus dicatat dan semua peserta yang direkam
            harus diberi tahu serta menyetujui perekaman. Segmen video digunakan sementara untuk
            pemrosesan YOLO dan ditangani sesuai <a href="/privacy">Kebijakan Privasi</a>.
          </p>
          <p>
            AI dapat keliru atau tidak menghasilkan event. Hasil deteksi adalah usulan, bukan
            jaminan skor atau keputusan resmi. Coach bertanggung jawab memeriksa, mengonfirmasi,
            atau mengoreksi event dan tetap dapat menggunakan input manual.
          </p>
        </section>

        <section className={styles.section}>
          <h2>5. Booking dan pembayaran</h2>
          <p>
            Harga, biaya layanan, penerima, dan instruksi pembayaran ditampilkan pada alur checkout.
            Status pembayaran ditentukan dari notifikasi atau pemeriksaan status gateway, bukan
            semata-mata dari halaman redirect. Ikuti nominal dan batas waktu yang tertera; jangan
            mengulangi pembayaran bila status masih belum jelas.
          </p>
          <p>
            Metode pembayaran mengikuti gateway yang ditampilkan saat checkout. Saat ini pembayaran
            QRIS menggunakan LxPay. Jika pembayaran tertunda, gagal, atau nominal tidak sesuai,
            hubungi dukungan sebelum membuat pembayaran baru. Kebijakan refund dan penyelesaian
            sengketa dapat bergantung pada status transaksi serta ketentuan penyedia pembayaran;
            hubungi kami untuk peninjauan.
          </p>
        </section>

        <section className={styles.section}>
          <h2>6. Layanan pihak ketiga dan ketersediaan</h2>
          <p>
            Login, penyimpanan, email, dan pembayaran dapat bergantung pada penyedia pihak ketiga.
            Peluit tidak mengendalikan ketersediaan sistem mereka. Fitur yang sedang diperbaiki atau
            belum tersedia akan ditampilkan di aplikasi; VIP saat ini belum aktif.
          </p>
        </section>

        <section className={styles.section}>
          <h2>7. Bantuan dan perubahan ketentuan</h2>
          <p>
            Untuk masalah penggunaan atau transaksi, hubungi{" "}
            <a href="mailto:support@leonxlab.com">support@leonxlab.com</a>. Pertanyaan tentang
            ketentuan dapat dikirim ke{" "}
            <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>. Versi terbaru akan
            tersedia di halaman ini. Jika perubahan berdampak penting pada penggunaan, kami akan
            berupaya menyampaikan pemberitahuan melalui aplikasi atau email.
          </p>
        </section>
      </main>
    </PublicPageShell>
  );
}

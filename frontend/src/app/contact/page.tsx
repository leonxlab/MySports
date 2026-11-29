import type { Metadata } from "next";
import { PublicPageShell } from "@/components/PublicPageShell";
import styles from "@/components/PublicPageShell.module.css";

export const metadata: Metadata = {
  title: "Kontak | Peluit",
  description: "Hubungi dukungan Peluit dan tim sumpah easy banget.",
};

export default function ContactPage() {
  return (
    <PublicPageShell>
      <main className={styles.main}>
        <h1>Hubungi Kami</h1>
        <p className={styles.intro}>Kami siap membantu penggunaan Peluit.</p>

        <section className={styles.section}>
          <h2>Bantuan pengguna</h2>
          <p>
            Untuk masalah akun, verifikasi role, booking, pembayaran, atau kendala teknis, kirim
            email ke <a href="mailto:support@leonxlab.com">support@leonxlab.com</a>. Sertakan email
            akun dan penjelasan masalah. Jangan kirim password, kode OTP, atau kunci API.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Pertanyaan perusahaan dan kebijakan</h2>
          <p>
            Untuk pertanyaan tentang Peluit, Kebijakan Privasi, Syarat dan Ketentuan, atau
            permintaan data, hubungi <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>.
          </p>
        </section>

        <aside className={styles.notice}>
          Jangan sertakan data pembayaran penuh, kata sandi, kode verifikasi, service-role key, atau
          kredensial rahasia dalam email dukungan.
        </aside>
      </main>
    </PublicPageShell>
  );
}

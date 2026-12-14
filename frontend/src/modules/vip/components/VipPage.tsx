"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import styles from "./Vip.module.css";

type IconName = "highlight" | "stats" | "badge" | "history" | "calendar" | "support";

const icons: Record<IconName, ReactNode> = {
  highlight: (
    <>
      <rect height="14" rx="2" width="18" x="3" y="5" />
      <path d="m10 9 5 3-5 3V9Z" />
    </>
  ),
  stats: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  badge: (
    <>
      <path d="m3 8 4 3 5-6 5 6 4-3-2 11H5L3 8Z" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect height="16" rx="2" width="18" x="3" y="5" />
      <path d="M8 3v4M16 3v4M3 10h18M9 15l2 2 4-4" />
    </>
  ),
  support: (
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-9 8.5 9 9 0 0 1-4-.9L3 21l1.5-4A8 8 0 1 1 21 11.5Z" />
      <path d="M9 10h6M9 14h4" />
    </>
  ),
};

function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      {icons[name]}
    </svg>
  );
}

export function CrownIcon({ size = 18 }: { size?: number }) {
  return <Icon name="badge" size={size} />;
}

const benefits: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "highlight",
    title: "Highlight otomatis",
    description: "Klip momen terbaik dari rekaman kamera match, siap dibagikan ke teman.",
  },
  {
    icon: "stats",
    title: "Statistik lanjutan",
    description: "Tren performa, perbandingan antar match, dan ringkasan per cabang olahraga.",
  },
  {
    icon: "badge",
    title: "Badge VIP di profil",
    description: "Tanda khusus di profil dan postinganmu di komunitas.",
  },
  {
    icon: "history",
    title: "Riwayat match lengkap",
    description: "Simpan dan buka kembali skor serta rekaman match lama kapan saja.",
  },
  {
    icon: "calendar",
    title: "Info open play lebih awal",
    description: "Dapat kabar sesi baru di sekitarmu sebelum slot cepat penuh.",
  },
  {
    icon: "support",
    title: "Bantuan prioritas",
    description: "Pertanyaan dan kendala akun dari anggota VIP dijawab lebih dulu.",
  },
];

const comparison: { feature: string; free: boolean; vip: boolean }[] = [
  { feature: "Gabung open play dan pinjam lapangan", free: true, vip: true },
  { feature: "Skor langsung dan statistik dasar", free: true, vip: true },
  { feature: "Diskusi dan komunitas", free: true, vip: true },
  { feature: "Highlight otomatis dari rekaman", free: false, vip: true },
  { feature: "Statistik lanjutan", free: false, vip: true },
  { feature: "Badge VIP", free: false, vip: true },
];

const faqs: { question: string; answer: string }[] = [
  {
    question: "Kapan Peluit VIP tersedia?",
    answer:
      "VIP masih kami siapkan. Tanggal peluncuran dan harganya akan diumumkan di aplikasi begitu siap.",
  },
  {
    question: "Apakah fitur gratis tetap bisa dipakai?",
    answer:
      "Ya. Open play, peminjaman lapangan dan alat, skor langsung, serta komunitas tetap gratis.",
  },
  {
    question: "Apakah saya akan ditagih sekarang?",
    answer:
      "Tidak. Belum ada pembayaran atau langganan yang bisa dibuat. Tombol langganan akan aktif saat VIP diluncurkan.",
  },
  {
    question: "Apakah daftar fitur VIP sudah pasti?",
    answer: "Belum. Daftar di halaman ini adalah rencana dan bisa berubah sebelum peluncuran.",
  },
];

function Check({ on }: { on: boolean }) {
  return on ? (
    <span aria-label="Termasuk" className={styles.checkOn} role="img">
      ✓
    </span>
  ) : (
    <span aria-label="Tidak termasuk" className={styles.checkOff} role="img">
      –
    </span>
  );
}

export function VipPage() {
  const { user } = useMe();

  return (
    <main className={styles.page}>
      <section aria-labelledby="vip-title" className={styles.hero}>
        <div className={styles.heroCopy}>
          <span className={styles.soonPill}>
            <span aria-hidden="true" className={styles.pulse} />
            Segera hadir
          </span>
          <h1 id="vip-title">
            Peluit <span className={styles.gold}>VIP</span>
          </h1>
          <p>
            Rekam, analisis, dan pamerkan permainan terbaikmu. Langganan VIP sedang kami siapkan
            untuk pemain yang ingin naik level.
          </p>
          <div className={styles.heroActions}>
            <VipSubscribeButton variant="hero" />
            <Link className={styles.ghostButton} href="/open-play">
              Main gratis dulu
            </Link>
          </div>
          <p className={styles.heroNote}>Belum ada pembayaran. Kamu tidak akan ditagih.</p>
        </div>
        <div aria-hidden="true" className={styles.heroCard}>
          <div className={styles.memberCard}>
            <div className={styles.memberTop}>
              <span className={styles.memberLogo}>
                <CrownIcon size={20} />
              </span>
              <span>PELUIT VIP</span>
            </div>
            <strong className={styles.memberName}>
              {user?.email?.split("@")[0] ?? "Nama kamu"}
            </strong>
            <div className={styles.memberBottom}>
              <span>Anggota sejak</span>
              <span>Segera</span>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="vip-benefits" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="vip-benefits">Yang sedang kami siapkan</h2>
          <p>Rencana fitur VIP. Daftar ini bisa berubah sebelum peluncuran.</p>
        </div>
        <ul className={styles.benefitGrid}>
          {benefits.map((benefit) => (
            <li className={styles.benefit} key={benefit.title}>
              <span className={styles.benefitIcon}>
                <Icon name={benefit.icon} />
              </span>
              <h3>{benefit.title}</h3>
              <p>{benefit.description}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="vip-plans" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="vip-plans">Pilihan paket</h2>
          <p>Harga diumumkan saat peluncuran.</p>
        </div>
        <div className={styles.planGrid}>
          <article className={styles.plan}>
            <h3>Gratis</h3>
            <p className={styles.planPrice}>Rp0</p>
            <p className={styles.planCaption}>Semua fitur inti Peluit.</p>
            <ul>
              {comparison
                .filter((row) => row.free)
                .map((row) => (
                  <li key={row.feature}>
                    <Check on /> {row.feature}
                  </li>
                ))}
            </ul>
            <span className={styles.currentPlan}>{user ? "Paket kamu saat ini" : "Tersedia"}</span>
          </article>
          <article className={`${styles.plan} ${styles.planVip}`}>
            <span className={styles.planRibbon}>Coming soon</span>
            <h3>
              <CrownIcon /> VIP
            </h3>
            <p className={styles.planPrice}>Segera</p>
            <p className={styles.planCaption}>Semua fitur gratis, ditambah:</p>
            <ul>
              {comparison
                .filter((row) => !row.free)
                .map((row) => (
                  <li key={row.feature}>
                    <Check on /> {row.feature}
                  </li>
                ))}
            </ul>
            <VipSubscribeButton variant="block" />
          </article>
        </div>
      </section>

      <section aria-labelledby="vip-compare" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="vip-compare">Bandingkan</h2>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Fitur</th>
                <th scope="col">Gratis</th>
                <th scope="col">VIP</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.feature}>
                  <th scope="row">{row.feature}</th>
                  <td>
                    <Check on={row.free} />
                  </td>
                  <td>
                    <Check on={row.vip} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="vip-faq" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="vip-faq">Pertanyaan umum</h2>
        </div>
        <div className={styles.faq}>
          {faqs.map((faq) => (
            <details key={faq.question}>
              <summary>{faq.question}</summary>
              <p>{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}

export function VipSubscribeButton({ variant = "link" }: { variant?: "link" | "hero" | "block" }) {
  if (variant === "link") {
    return (
      <Link className={styles.subscribeLink} href="/vip">
        <CrownIcon size={16} />
        Langganan VIP
        <span className={styles.soonTag}>Segera</span>
      </Link>
    );
  }
  return (
    <button
      aria-disabled="true"
      className={variant === "hero" ? styles.heroButton : styles.blockButton}
      disabled
      title="Langganan VIP belum tersedia"
      type="button"
    >
      <CrownIcon size={18} />
      Langganan VIP
      <span className={styles.soonTag}>Coming soon</span>
    </button>
  );
}

import type { ReactNode } from "react";
import styles from "./AuthShell.module.css";

type FeatureIconName = "players" | "court" | "chat";

const features: {
  title: string;
  description: string;
  icon: FeatureIconName;
}[] = [
  {
    title: "Open play",
    description: "Gabung sesi main di dekatmu.",
    icon: "players",
  },
  {
    title: "Lapangan dan alat",
    description: "Ajukan peminjaman langsung ke pemiliknya.",
    icon: "court",
  },
  {
    title: "Komunitas",
    description: "Ikuti obrolan olahraga yang kamu suka.",
    icon: "chat",
  },
];

function Brand() {
  return (
    <div className={styles.brand} aria-label="Peluit">
      <img alt="" className={styles.brandMark} src="/brand/peluit-mark.png" />
      <span className={styles.brandWord}>ELUIT</span>
    </div>
  );
}

function TeamCredit() {
  return (
    <p className={styles.teamCredit}>
      Dibuat oleh tim <strong>sumpah easy banget</strong>
      <br />
      GDGOC ITB - Stack 2026
    </p>
  );
}

function FeatureIcon({ name }: { name: FeatureIconName }) {
  return (
    <span className={styles.featureIcon} aria-hidden="true">
      <svg fill="none" height="18" viewBox="0 0 24 24" width="18">
        {name === "players" ? (
          <>
            <circle cx="9" cy="8" r="3" />
            <path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16 5.3a3 3 0 0 1 0 5.8M17 13.4a4.5 4.5 0 0 1 3.5 4.4V19" />
          </>
        ) : name === "court" ? (
          <>
            <rect height="16" rx="2" width="18" x="3" y="4" />
            <path d="M12 4v16M3 12h18M8 9v6M16 9v6" />
          </>
        ) : (
          <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.1-.6L4 20l1.6-4.2a7.5 7.5 0 1 1 14.4-4.3Z" />
        )}
      </svg>
    </span>
  );
}

export function AuthShell({
  children,
  compactMobile = false,
}: {
  children: ReactNode;
  compactMobile?: boolean;
}) {
  return (
    <main className={styles.page}>
      <section className={styles.brandPanel} aria-label="Tentang Peluit">
        <Brand />
        <p className={styles.tagline}>
          Cari teman main, gabung open play,
          <br />
          dan pinjam lapangan atau alat.
        </p>
        <ul className={styles.featureList}>
          {features.map((feature) => (
            <li className={styles.feature} key={feature.title}>
              <FeatureIcon name={feature.icon} />
              <span className={styles.featureCopy}>
                <strong>{feature.title}</strong>
                <small>{feature.description}</small>
              </span>
            </li>
          ))}
        </ul>
        <TeamCredit />
      </section>

      <section className={styles.formPanel} aria-label="Autentikasi">
        <header className={`${styles.mobileBrand} ${compactMobile ? styles.compactBrand : ""}`}>
          <Brand />
          {!compactMobile ? (
            <p className={styles.mobileTagline}>
              Cari teman main, gabung open play,
              <br />
              dan pinjam lapangan atau alat.
            </p>
          ) : null}
          <TeamCredit />
        </header>
        <div className={styles.formCard}>{children}</div>
      </section>
    </main>
  );
}

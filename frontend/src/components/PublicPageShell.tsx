import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./PublicPageShell.module.css";

const links = [
  { href: "/help", label: "Petunjuk" },
  { href: "/contact", label: "Kontak" },
  { href: "/privacy", label: "Privasi" },
  { href: "/terms", label: "Syarat" },
];

export function PublicPageShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/">
          Peluit
        </Link>
        <nav aria-label="Navigasi informasi" className={styles.navigation}>
          {links.map((link) => (
            <Link href={link.href} key={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      {children}
      <footer className={styles.footer}>
        <span>Peluit oleh sumpah easy banget</span>
        <nav aria-label="Kontak">
          <a href="mailto:support@leonxlab.com">support@leonxlab.com</a>
          <a href="mailto:company@leonxlab.com">company@leonxlab.com</a>
        </nav>
      </footer>
    </div>
  );
}

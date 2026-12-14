"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import styles from "./FeedShell.module.css";

export type FeedNavItem =
  | "home"
  | "discussion"
  | "community"
  | "open-play"
  | "venues"
  | "equipment"
  | "notifications"
  | "vip"
  | "admin";

export const navigation: { id: FeedNavItem; label: string; href: string; icon: ReactNode }[] = [
  {
    id: "home",
    label: "Jelajah",
    href: "/",
    icon: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  },
  {
    id: "discussion",
    label: "Diskusi",
    href: "/community",
    icon: (
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-9 8.5 9 9 0 0 1-4-.9L3 21l1.5-4A8 8 0 1 1 21 11.5Z" />
      </>
    ),
  },
  {
    id: "open-play",
    label: "Open play",
    href: "/open-play",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M7 4.5c2.5 2 3.5 4 3.5 7.5S9.5 17.5 7 19.5M17 4.5c-2.5 2-3.5 4-3.5 7.5s1 5.5 3.5 7.5" />
      </>
    ),
  },
  {
    id: "venues",
    label: "Lapangan",
    href: "/venues",
    icon: (
      <>
        <rect height="16" rx="2" width="18" x="3" y="4" />
        <path d="M7 8h3v3H7zM14 8h3v3h-3zM7 14h3v3H7zM14 14h3v3h-3z" />
      </>
    ),
  },
  {
    id: "community",
    label: "Komunitas",
    href: "/community/groups",
    icon: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5.2a3 3 0 0 1 0 5.6M18 14a5 5 0 0 1 3 5v1" />
      </>
    ),
  },
];

export const utilityNavigation: {
  id: FeedNavItem;
  label: string;
  href: string;
  icon: ReactNode;
}[] = [
  {
    id: "equipment",
    label: "Peminjaman alat",
    href: "/equipment",
    icon: (
      <>
        <path d="m4 8 8-4 8 4-8 4-8-4Z" />
        <path d="m4 12 8 4 8-4M4 16l8 4 8-4M12 12v8" />
      </>
    ),
  },
  {
    id: "notifications",
    label: "Notifikasi",
    href: "/notifications",
    icon: <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />,
  },
  {
    id: "vip",
    label: "Langganan VIP",
    href: "/vip",
    icon: <path d="m3 8 4 3 5-6 5 6 4-3-2 11H5L3 8Z" />,
  },
  {
    id: "admin",
    label: "Admin",
    href: "/admin",
    icon: (
      <>
        <path d="M12 3 19 6v5c0 4.5-2.7 8-7 10-4.3-2-7-5.5-7-10V6l7-3Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
  },
];

export function FeedShell({
  activeNav,
  children,
  header,
  rightPanel,
  hideCompose = false,
}: {
  activeNav?: FeedNavItem;
  children: ReactNode;
  header?: ReactNode;
  rightPanel?: ReactNode;
  hideCompose?: boolean;
}) {
  return (
    <div
      className={styles.shell}
      data-active-nav={activeNav ?? ""}
      data-hide-compose={hideCompose ? "true" : "false"}
    >
      <section className={styles.center}>
        {header ? <div className={styles.stickyHeader}>{header}</div> : null}
        {children}
        <footer className={styles.legalFooter}>
          <nav aria-label="Informasi dan bantuan">
            <Link href="/help">Petunjuk</Link>
            <Link href="/contact">Kontak</Link>
            <Link href="/privacy">Privasi</Link>
            <Link href="/terms">Syarat</Link>
          </nav>
          <span>Peluit oleh sumpah easy banget</span>
        </footer>
      </section>

      <aside aria-label="Panel samping" className={styles.rightPanel}>
        {rightPanel}
      </aside>
    </div>
  );
}

export function LogoutButton({ compact = false }: { compact?: boolean }) {
  const { signOut } = useMe();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function logout() {
    setPending(true);
    setError(null);
    try {
      await signOut();
      router.replace("/login");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal keluar. Coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={`${styles.logoutContainer}${compact ? ` ${styles.logoutCompact}` : ""}`}>
      <button
        aria-label="Keluar"
        className={styles.logoutButton}
        disabled={pending}
        onClick={() => void logout()}
        title="Keluar"
        type="button"
      >
        <svg
          aria-hidden="true"
          fill="none"
          height="20"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
          width="20"
        >
          <path d="M10 17l5-5-5-5M15 12H3M21 19V5" />
        </svg>
        <span>{pending ? "Keluar..." : "Keluar"}</span>
      </button>
      {error ? (
        <p className={styles.logoutError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function RightPanel({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <section className={styles.panelCard}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}

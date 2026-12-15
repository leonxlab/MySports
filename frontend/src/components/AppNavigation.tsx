"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import {
  LogoutButton,
  navigation,
  utilityNavigation,
  type FeedNavItem,
} from "@/components/feed/FeedShell";
import { MyProfilePopup } from "@/modules/accounts/components/ProfilePages";
import { env } from "@/lib/env";
import styles from "@/components/feed/FeedShell.module.css";

function activeItem(pathname: string): FeedNavItem | null {
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/community/groups")) return "community";
  if (pathname.startsWith("/community")) return "discussion";
  if (pathname.startsWith("/open-play") || pathname.startsWith("/coach/open-play")) {
    return "open-play";
  }
  if (pathname.startsWith("/venues") || pathname.startsWith("/owner/venues")) return "venues";
  if (pathname.startsWith("/equipment")) return "equipment";
  if (pathname.startsWith("/notifications")) return "notifications";
  if (pathname.startsWith("/vip")) return "vip";
  if (pathname === "/") return "home";
  return null;
}

function isScoringPage(pathname: string) {
  return (
    pathname === "/demo/live-scoring" ||
    (pathname === "/" && process.env.NODE_ENV === "development" && env.appMode === "dev") ||
    pathname.startsWith("/device/camera/") ||
    pathname.startsWith("/coach/session/") ||
    pathname.startsWith("/coach/match/")
  );
}

export function AppNavigation({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, me } = useMe();
  const [profileOpen, setProfileOpen] = useState(false);
  const hidden = isScoringPage(pathname);
  const onAuthPage = pathname.startsWith("/login") || pathname.startsWith("/register");
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    setProfileOpen(false);
    menuRef.current?.removeAttribute("open");
  }, [pathname]);
  useEffect(() => {
    function closeMenu(event: MouseEvent | KeyboardEvent) {
      const menu = menuRef.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        menu.removeAttribute("open");
        menu.querySelector("summary")?.focus();
        return;
      }
      if (!menu.contains(event.target as Node)) menu.removeAttribute("open");
    }
    document.addEventListener("click", closeMenu);
    document.addEventListener("keydown", closeMenu);
    return () => {
      document.removeEventListener("click", closeMenu);
      document.removeEventListener("keydown", closeMenu);
    };
  }, []);
  const name = me?.display_name ?? user?.email?.split("@")[0] ?? "Kamu";
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
  const isAdmin = me?.roles.includes("admin") ?? false;
  const active = activeItem(pathname);
  const visibleUtilities = utilityNavigation.filter((item) => item.id !== "admin" || isAdmin);

  return (
    <div
      className={`${styles.appChrome}${hidden ? ` ${styles.scoringChrome}` : ""}`}
      data-app-chrome="true"
    >
      {!hidden ? (
        <>
          <header className={styles.topbar}>
            <div className={styles.topbarInner}>
              <Link className={styles.brand} href="/" aria-label="Peluit, beranda">
                <Image
                  alt=""
                  className={styles.brandMark}
                  height={57}
                  priority
                  src="/brand/peluit-mark.png"
                  width={38}
                />
                <span className={styles.brandWord}>ELUIT</span>
              </Link>
              <nav aria-label="Navigasi utama" className={styles.topNavigation}>
                {navigation.map((item) => (
                  <Link
                    aria-current={active === item.id ? "page" : undefined}
                    className={`${styles.topNavLink}${
                      active === item.id ? ` ${styles.active}` : ""
                    }`}
                    href={item.href}
                    key={item.id}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>
              <div className={styles.topbarActions}>
                <Link
                  aria-current={active === "vip" ? "page" : undefined}
                  className={styles.vipLink}
                  href="/vip"
                  title="Langganan VIP"
                >
                  <svg
                    aria-hidden="true"
                    fill="none"
                    height="16"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                    width="16"
                  >
                    <path d="m3 8 4 3 5-6 5 6 4-3-2 11H5L3 8Z" />
                  </svg>
                  <span className={styles.actionLabel}>VIP</span>
                </Link>
                {!onAuthPage ? (
                  <Link
                    className={styles.compose}
                    href={user ? "/coach/open-play/new" : "/login"}
                    title="Buat sesi"
                  >
                    <span aria-hidden="true" className={styles.composePlus}>
                      +
                    </span>
                    <span className={styles.actionLabel}>Buat sesi</span>
                  </Link>
                ) : null}
                <details className={styles.utilityMenu} ref={menuRef}>
                  <summary aria-label="Menu lainnya">
                    <svg
                      aria-hidden="true"
                      fill="none"
                      height="18"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeWidth="2"
                      viewBox="0 0 24 24"
                      width="18"
                    >
                      <path d="M4 7h16M4 12h16M4 17h16" />
                    </svg>
                    <span className={styles.utilityMenuLabel}>Menu</span>
                  </summary>
                  <div className={styles.utilityMenuPanel}>
                    {visibleUtilities.map((item) => (
                      <Link
                        aria-current={active === item.id ? "page" : undefined}
                        className={styles.utilityMenuLink}
                        href={item.href}
                        key={item.id}
                        onClick={(event) => {
                          event.currentTarget.closest("details")?.removeAttribute("open");
                        }}
                      >
                        <svg
                          aria-hidden="true"
                          fill="none"
                          height="18"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.8"
                          viewBox="0 0 24 24"
                          width="18"
                        >
                          {item.icon}
                        </svg>
                        {item.label}
                      </Link>
                    ))}
                    {user ? <LogoutButton /> : null}
                  </div>
                </details>
                {user ? (
                  <button
                    aria-expanded={profileOpen}
                    aria-haspopup="dialog"
                    aria-label={`Buka profil ${name}`}
                    className={styles.accountButton}
                    onClick={() => setProfileOpen((current) => !current)}
                    type="button"
                  >
                    {me?.photo_url ? (
                      <img alt="" className={styles.avatar} src={me.photo_url} />
                    ) : (
                      <span aria-hidden="true" className={styles.avatar}>
                        {initials}
                      </span>
                    )}
                  </button>
                ) : onAuthPage ? null : (
                  <Link className={styles.loginButton} href="/login">
                    Masuk
                  </Link>
                )}
              </div>
            </div>
          </header>
          <nav aria-label="Navigasi cepat" className={styles.mobileNavigation}>
            {navigation.map((item) => (
              <Link
                aria-current={active === item.id ? "page" : undefined}
                aria-label={item.label}
                className={`${styles.navLink}${active === item.id ? ` ${styles.active}` : ""}`}
                href={item.href}
                key={item.id}
                title={item.label}
              >
                <svg
                  aria-hidden="true"
                  fill="none"
                  height="21"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.7"
                  viewBox="0 0 24 24"
                  width="21"
                >
                  {item.icon}
                </svg>
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>
          {profileOpen && user ? <MyProfilePopup onClose={closeProfile} /> : null}
        </>
      ) : null}
      <div className={styles.appContent}>{children}</div>
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./ListingCard.module.css";

export type ListingTone = "success" | "warning" | "danger" | "neutral";
export type ListingIcon = "clock" | "pin" | "court" | "money" | "users";

const iconPaths: Record<ListingIcon, ReactNode> = {
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  court: (
    <>
      <rect height="16" rx="2" width="18" x="3" y="4" />
      <path d="M12 4v16M3 12h18" />
    </>
  ),
  money: (
    <>
      <rect height="12" rx="2" width="20" x="2" y="6" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5.2a3 3 0 0 1 0 5.6M18 14a5 5 0 0 1 3 5v1" />
    </>
  ),
};

export function ListingCard({
  href,
  title,
  eyebrow,
  status,
  dateBlock,
  avatar,
  meta,
  progress,
  price,
  actions,
}: {
  href: string;
  title: string;
  eyebrow?: string;
  status?: { label: string; tone: ListingTone };
  dateBlock?: { day: string; month: string; weekday: string };
  avatar?: string;
  meta: { icon: ListingIcon; label: ReactNode }[];
  progress?: { value: number; max: number; label: string };
  price?: { value: string; caption?: string };
  actions?: ReactNode;
}) {
  const percent =
    progress && progress.max > 0 ? Math.min(100, (progress.value / progress.max) * 100) : 0;

  return (
    <article className={styles.card}>
      {dateBlock ? (
        <div aria-hidden="true" className={styles.dateBlock}>
          <span>{dateBlock.weekday}</span>
          <strong>{dateBlock.day}</strong>
          <span>{dateBlock.month}</span>
        </div>
      ) : (
        <div aria-hidden="true" className={styles.avatar}>
          {avatar}
        </div>
      )}
      <div className={styles.body}>
        <div className={styles.topRow}>
          {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
          {status ? (
            <span className={`${styles.status} ${styles[status.tone]}`}>{status.label}</span>
          ) : null}
        </div>
        <h2 className={styles.title}>
          <Link href={href}>{title}</Link>
        </h2>
        <ul className={styles.meta}>
          {meta.map((item, index) => (
            <li key={index}>
              <svg
                aria-hidden="true"
                fill="none"
                height="16"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
                viewBox="0 0 24 24"
                width="16"
              >
                {iconPaths[item.icon]}
              </svg>
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
        {progress ? (
          <div className={styles.progress}>
            <div className={styles.progressLabel}>
              <span>{progress.label}</span>
              <strong>
                {progress.value}/{progress.max}
              </strong>
            </div>
            <div
              aria-label={progress.label}
              aria-valuemax={progress.max}
              aria-valuemin={0}
              aria-valuenow={progress.value}
              className={styles.track}
              role="progressbar"
            >
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
        ) : null}
        <div className={styles.footer}>
          {price ? (
            <div className={styles.price}>
              <strong>{price.value}</strong>
              {price.caption ? <span>{price.caption}</span> : null}
            </div>
          ) : (
            <span />
          )}
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
      </div>
    </article>
  );
}

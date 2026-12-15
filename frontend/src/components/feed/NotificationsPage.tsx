"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState, Skeleton } from "./FeedComponents";
import { FeedShell, RightPanel } from "./FeedShell";
import componentStyles from "./FeedComponents.module.css";
import styles from "./FeedPage.module.css";
import { notificationsApi } from "@/modules/notifications/api";
import type {
  NotificationItem,
  NotificationKind,
  NotificationPage,
} from "@/modules/notifications/types";

const icons = {
  reply: "↩",
  like: "♡",
  "open-play": "◉",
  venue: "⌂",
  equipment: "⌁",
  application: "✓",
  system: "•",
} satisfies Record<NotificationKind, string>;

export function NotificationsPage() {
  const router = useRouter();
  const [page, setPage] = useState<NotificationPage>({ items: [], next_cursor: null });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unreadCount = page.items.filter((notification) => notification.unread).length;

  useEffect(() => {
    let active = true;
    notificationsApi
      .list()
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Notifikasi gagal dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const header = (
    <div className={styles.headerInner}>
      <h1 className={styles.pageTitle}>Notifikasi</h1>
    </div>
  );
  const rightPanel = (
    <RightPanel title="Aktivitas">
      <p className={styles.muted}>{unreadCount} notifikasi belum dibaca.</p>
    </RightPanel>
  );

  async function markRead(notification: NotificationItem) {
    setError(null);
    if (notification.unread) {
      setMarkingId(notification.id);
      try {
        await notificationsApi.markRead(notification.id);
        setPage((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === notification.id
              ? { ...item, unread: false, read_at: new Date().toISOString() }
              : item,
          ),
        }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Status notifikasi gagal diperbarui.");
        return;
      } finally {
        setMarkingId(null);
      }
    }
    router.push(notification.href);
  }

  async function markAllRead() {
    setError(null);
    try {
      await notificationsApi.markAllRead();
      const readAt = new Date().toISOString();
      setPage((current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, unread: false, read_at: readAt })),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notifikasi gagal ditandai dibaca.");
    }
  }

  async function loadMore() {
    if (!page.next_cursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const next = await notificationsApi.list({ cursor: page.next_cursor });
      setPage((current) => ({
        ...next,
        items: [...current.items, ...next.items],
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notifikasi berikutnya gagal dimuat.");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <FeedShell activeNav="notifications" header={header} rightPanel={rightPanel}>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <Skeleton rows={3} /> : null}
      {!loading && !error && page.items.length === 0 ? (
        <EmptyState
          description="Kabar soal sesi, booking, dan balasan diskusi akan muncul di sini."
          title="Belum ada notifikasi"
        />
      ) : null}
      {unreadCount ? (
        <button className={styles.secondaryAction} onClick={() => void markAllRead()} type="button">
          Tandai semua dibaca
        </button>
      ) : null}
      {page.items.map((notification) => (
        <button
          aria-label={`${notification.unread ? "Tandai sudah dibaca: " : ""}${notification.title}`}
          className={`${componentStyles.notificationRow}${notification.unread ? ` ${componentStyles.unread}` : ""}`}
          key={notification.id}
          onClick={() => void markRead(notification)}
          disabled={markingId === notification.id}
          type="button"
        >
          <span aria-hidden="true" className={componentStyles.notificationIcon}>
            {icons[notification.kind] ?? icons.system}
          </span>
          <span className={componentStyles.notificationText}>
            <strong>{notification.title}</strong>
            <span>{notification.body}</span>
            <time>{new Date(notification.created_at).toLocaleString("id-ID")}</time>
          </span>
          {notification.unread ? (
            <span aria-label="Belum dibaca" className={componentStyles.unreadDot} />
          ) : null}
        </button>
      ))}
      {page.next_cursor ? (
        <button
          className={styles.secondaryAction}
          disabled={loadingMore}
          onClick={() => void loadMore()}
          type="button"
        >
          {loadingMore ? "Memuat..." : "Muat lebih banyak"}
        </button>
      ) : null}
    </FeedShell>
  );
}

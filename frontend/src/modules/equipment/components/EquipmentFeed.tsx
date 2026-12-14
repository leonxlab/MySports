"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  EmptyState,
  FeedShell,
  PostCard,
  RightPanel,
  Skeleton,
  StatusPill,
  TabBar,
} from "@/components/feed";
import styles from "@/components/feed/FeedPage.module.css";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import { equipmentApi } from "../api";
import type { EquipmentItem, EquipmentRequestStatus } from "../types";

type FeedFilter = "all" | "offer" | "request";

export function EquipmentFeed({
  mode = "all",
  itemId,
}: {
  mode?: "all" | "mine" | "detail";
  itemId?: string;
}) {
  const { user } = useMe();
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const title =
    mode === "mine" ? "Alat saya" : mode === "detail" ? "Detail alat" : "Peminjaman alat";

  const fetchItems = useCallback(async () => {
    if (mode === "detail" && itemId) return [await equipmentApi.getEquipment(itemId)];
    return equipmentApi.searchEquipment({
      kind: filter === "all" ? undefined : filter,
      mine: mode === "mine" ? true : undefined,
      limit: 50,
    });
  }, [filter, itemId, mode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchItems()
      .then((result) => {
        if (active) setItems(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Daftar alat gagal dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchItems]);

  async function reload() {
    setItems(await fetchItems());
  }

  async function requestItem(item: EquipmentItem, period: string, quantity: number) {
    if (!user || actingId) return;
    setActingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await equipmentApi.rentEquipment(item.id, { period, quantity });
      setNotice("Permintaan pinjam dikirim kepada pemilik alat.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Permintaan pinjam gagal dikirim.");
    } finally {
      setActingId(null);
    }
  }

  async function reviewRequest(
    itemId: string,
    requestId: string,
    status: Extract<EquipmentRequestStatus, "approved" | "rejected">,
  ) {
    if (actingId) return;
    setActingId(requestId);
    setError(null);
    setNotice(null);
    try {
      await equipmentApi.reviewRequest(itemId, requestId, status);
      setNotice(
        status === "approved" ? "Permintaan pinjam disetujui." : "Permintaan pinjam ditolak.",
      );
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Permintaan pinjam gagal diperbarui.");
    } finally {
      setActingId(null);
    }
  }

  const header = (
    <div className={styles.headerInner}>
      <h1 className={styles.pageTitle}>{title}</h1>
      {mode === "all" ? (
        <TabBar
          label="Jenis postingan alat"
          onChange={(value) => setFilter(value as FeedFilter)}
          tabs={[
            { value: "all", label: "Semua" },
            { value: "offer", label: "Tawarkan alat" },
            { value: "request", label: "Cari pinjaman" },
          ]}
          value={filter}
        />
      ) : null}
    </div>
  );
  const rightPanel = (
    <>
      <RightPanel title="Bagikan alat">
        <p className={styles.muted}>
          Tawarkan alat atau lihat permintaan pinjaman dari pemain lain.
        </p>
        <Link className={styles.panelAction} href="/equipment/new">
          Buat postingan alat
        </Link>
        {user ? (
          <Link className={styles.panelAction} href="/equipment/mine">
            Lihat alat saya
          </Link>
        ) : null}
      </RightPanel>
    </>
  );

  return (
    <FeedShell activeNav="equipment" header={header} rightPanel={rightPanel}>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.inlineMessage} role="status">
          {notice}
        </p>
      ) : null}
      {loading ? <Skeleton rows={3} /> : null}
      {!loading && !items.length ? (
        <EmptyState
          description="Belum ada penawaran atau permintaan alat yang cocok."
          title="Tidak ada postingan alat"
        />
      ) : null}
      {items.map((item) => (
        <EquipmentPost
          key={item.id}
          actingId={actingId}
          item={item}
          userId={user?.id ?? null}
          onRequest={(period, quantity) => void requestItem(item, period, quantity)}
          onRequestStatus={(requestId, status) => void reviewRequest(item.id, requestId, status)}
        />
      ))}
    </FeedShell>
  );
}

function EquipmentPost({
  item,
  userId,
  actingId,
  onRequest,
  onRequestStatus,
}: {
  item: EquipmentItem;
  userId: string | null;
  actingId: string | null;
  onRequest: (period: string, quantity: number) => void;
  onRequestStatus: (
    requestId: string,
    status: Extract<EquipmentRequestStatus, "approved" | "rejected">,
  ) => void;
}) {
  const [period, setPeriod] = useState("");
  const [quantity, setQuantity] = useState(1);
  const isOwner = userId === item.owner_id;
  const ownRequest = item.requests.find((request) => request.requester_id === userId);
  const title = `${item.kind === "offer" ? "Penawaran" : "Permintaan"} alat · ${item.name}`;

  return (
    <PostCard
      authorName={item.owner?.display_name ?? "Pemain"}
      body={
        item.description ??
        (item.kind === "offer" ? "Menawarkan alat untuk dipinjam." : "Mencari alat untuk dipinjam.")
      }
      replyHref={`/equipment/${item.id}`}
      sport={item.sport ?? ""}
      time={new Date(item.created_at).toLocaleString("id-ID")}
      title={title}
    >
      <StatusPill status={item.active ? "Tersedia" : "Tidak tersedia"} />
      <div className={styles.detailGrid}>
        <div>
          <strong>Kondisi</strong>
          {item.condition || "Belum disebutkan"}
        </div>
        <div>
          <strong>Jumlah</strong>
          {item.quantity}
        </div>
        <div>
          <strong>Periode</strong>
          {item.period}
        </div>
        <div>
          <strong>Lokasi</strong>
          {item.location_label}
        </div>
        {item.kind === "offer" ? (
          <>
            <div>
              <strong>Biaya per hari</strong>
              {item.price_per_day ? `Rp ${item.price_per_day.toLocaleString("id-ID")}` : "Gratis"}
            </div>
            <div>
              <strong>Deposit</strong>
              {item.deposit ? `Rp ${item.deposit.toLocaleString("id-ID")}` : "Tidak ada"}
            </div>
          </>
        ) : null}
      </div>
      {item.kind === "offer" && !isOwner && item.active ? (
        userId ? (
          ownRequest ? (
            <p className={styles.inlineMessage}>
              Permintaan kamu: {ownRequest.status === "pending" ? "menunggu" : ownRequest.status}
            </p>
          ) : (
            <form
              className={styles.cardActions}
              onSubmit={(event) => {
                event.preventDefault();
                onRequest(period, quantity);
              }}
            >
              <input
                aria-label={`Periode pinjam untuk ${item.name}`}
                onChange={(event) => setPeriod(event.target.value)}
                placeholder="Periode yang diinginkan"
                required
                value={period}
              />
              <input
                aria-label={`Jumlah ${item.name}`}
                max={item.quantity}
                min={1}
                onChange={(event) => setQuantity(Number(event.target.value))}
                required
                type="number"
                value={quantity}
              />
              <button
                className={styles.primaryAction}
                disabled={actingId === item.id}
                type="submit"
              >
                {actingId === item.id ? "Mengirim..." : "Ajukan pinjam"}
              </button>
            </form>
          )
        ) : (
          <Link className={styles.primaryAction} href="/login">
            Masuk untuk mengajukan
          </Link>
        )
      ) : null}
      {item.kind === "request" && !isOwner ? (
        <Link className={styles.primaryAction} href="/equipment/new">
          Tawarkan alat
        </Link>
      ) : null}
      {isOwner && item.requests.length ? (
        <section className={styles.section}>
          <h2>Permintaan pinjam</h2>
          {item.requests.map((request) => (
            <div className={styles.cardActions} key={request.id}>
              <span className={styles.muted}>
                {request.requester?.display_name ?? "Pemain"} · {request.period} · {request.status}
              </span>
              {request.status === "pending" ? (
                <>
                  <button
                    className={styles.primaryAction}
                    disabled={actingId === request.id}
                    onClick={() => onRequestStatus(request.id, "approved")}
                    type="button"
                  >
                    Setujui
                  </button>
                  <button
                    className={styles.secondaryAction}
                    disabled={actingId === request.id}
                    onClick={() => onRequestStatus(request.id, "rejected")}
                    type="button"
                  >
                    Tolak
                  </button>
                </>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </PostCard>
  );
}

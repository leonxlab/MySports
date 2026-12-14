"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ChipFilter,
  EmptyState,
  FeedShell,
  ListingCard,
  RightPanel,
  Skeleton,
} from "@/components/feed";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import { rupiah, SPORT_LABEL, useLoad } from "@/modules/payments";
import { SPORTS, type Sport } from "@/modules/venues";
import { openPlayApi } from "../api";
import type { OpenPlayView } from "../types";
import styles from "@/components/feed/FeedPage.module.css";

function openPlayStatus(status: string) {
  if (status === "open") return "Terbuka";
  if (status === "closed") return "Penuh";
  if (status === "cancelled") return "Dibatalkan";
  return "Selesai";
}

export function OpenPlayList() {
  const { user } = useMe();
  const [sport, setSport] = useState<Sport | "">("");
  const [date, setDate] = useState("");
  const list = useLoad(
    () => openPlayApi.search({ sport: sport || undefined, date: date || undefined }),
    [sport, date],
  );
  const header = (
    <div className={styles.headerInner}>
      <h1 className={styles.pageTitle}>Open play</h1>
      <ChipFilter
        label="Filter cabang olahraga"
        onChange={(value) => setSport(value as Sport | "")}
        options={[
          { value: "", label: "Semua cabang" },
          ...SPORTS.map((item) => ({ value: item, label: SPORT_LABEL[item] })),
        ]}
        value={sport}
      />
      <div className={styles.filters}>
        <label className={styles.filterField}>
          Tanggal
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
      </div>
    </div>
  );
  const rightPanel = (
    <RightPanel title="Atur pencarian">
      <p className={styles.muted}>Cari sesi olahraga berdasarkan cabang dan tanggal.</p>
      <Link className={styles.panelAction} href="/coach/open-play/new">
        Buat open play
      </Link>
    </RightPanel>
  );

  return (
    <FeedShell activeNav="open-play" header={header} rightPanel={rightPanel}>
      {list.loading ? <Skeleton /> : null}
      {list.error ? (
        <p className={styles.error} role="alert">
          {list.error}
        </p>
      ) : null}
      {!list.loading && !list.error && list.data?.length === 0 ? (
        <EmptyState
          action={
            sport || date ? (
              <button
                onClick={() => {
                  setSport("");
                  setDate("");
                }}
                type="button"
              >
                Reset filter
              </button>
            ) : (
              <Link href={user ? "/coach/open-play/new" : "/login"}>Buat open play</Link>
            )
          }
          description={
            sport || date
              ? "Coba ubah cabang olahraga atau tanggal pencarian."
              : "Belum ada sesi terbuka saat ini. Buat sesi pertamamu dan ajak teman main."
          }
          title="Belum ada open play"
        />
      ) : null}
      {list.data?.map((openPlay) => (
        <OpenPlayCard
          key={openPlay.id}
          openPlay={openPlay}
          joinHref={user ? `/open-play/${openPlay.id}` : "/login"}
        />
      ))}
    </FeedShell>
  );
}

function OpenPlayCard({ openPlay, joinHref }: { openPlay: OpenPlayView; joinHref: string }) {
  const start = new Date(openPlay.startsAt);
  const end = new Date(openPlay.endsAt);
  const time = (value: Date) => value.toLocaleTimeString("id-ID", { timeStyle: "short" });
  const remaining = Math.max(0, openPlay.quota - openPlay.confirmed);
  const isOpen = openPlay.status === "open" && remaining > 0;
  const status =
    openPlay.status === "open"
      ? remaining > 0
        ? remaining <= 2
          ? { label: `Sisa ${remaining} slot`, tone: "warning" as const }
          : { label: "Terbuka", tone: "success" as const }
        : { label: "Penuh", tone: "neutral" as const }
      : openPlay.status === "cancelled"
        ? { label: "Dibatalkan", tone: "danger" as const }
        : { label: openPlayStatus(openPlay.status), tone: "neutral" as const };
  const detailHref = `/open-play/${openPlay.id}`;

  return (
    <ListingCard
      actions={
        <>
          <Link className={styles.secondaryAction} href={detailHref}>
            Detail
          </Link>
          {isOpen ? (
            <Link className={styles.primaryAction} href={joinHref}>
              Gabung
            </Link>
          ) : null}
        </>
      }
      dateBlock={{
        weekday: start.toLocaleDateString("id-ID", { weekday: "short" }),
        day: start.toLocaleDateString("id-ID", { day: "numeric" }),
        month: start.toLocaleDateString("id-ID", { month: "short" }),
      }}
      eyebrow={SPORT_LABEL[openPlay.sport]}
      href={detailHref}
      meta={[
        { icon: "clock", label: `${time(start)} – ${time(end)}` },
        { icon: "court", label: `${openPlay.venueName} · ${openPlay.courtName}` },
        ...(openPlay.distanceM !== undefined
          ? [{ icon: "pin" as const, label: `${(openPlay.distanceM / 1000).toFixed(1)} km` }]
          : []),
      ]}
      price={{
        value: openPlay.price === 0 ? "Gratis" : rupiah(openPlay.price),
        caption: openPlay.price === 0 ? undefined : "per pemain",
      }}
      progress={{ label: "Pemain terdaftar", max: openPlay.quota, value: openPlay.confirmed }}
      status={status}
      title={`${SPORT_LABEL[openPlay.sport]} di ${openPlay.venueName}`}
    />
  );
}

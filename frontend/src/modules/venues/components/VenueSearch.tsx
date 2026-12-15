"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import {
  ChipFilter,
  EmptyState,
  FeedShell,
  ListingCard,
  RightPanel,
  Skeleton,
} from "@/components/feed";
import styles from "@/components/feed/FeedPage.module.css";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import { rupiah, SPORT_LABEL, useAction } from "@/modules/payments";
import { SPORTS, type Sport, type VenueView } from "../types";
import { venuesApi } from "../api";
import mapStyles from "./VenueMapPicker.module.css";

const DEFAULT_POS = { lat: -6.2, lng: 106.816 };
const VENUE_MAP_HEIGHT = 280;
const VenueMapPicker = dynamic(
  () => import("./VenueMapPicker").then((module) => module.VenueMapPicker),
  {
    ssr: false,
    loading: () => (
      <div className={mapStyles.placeholder} role="status" style={{ height: VENUE_MAP_HEIGHT }}>
        Memuat peta…
      </div>
    ),
  },
);

export function VenueSearch() {
  const { user, me } = useMe();
  const [pos, setPos] = useState(DEFAULT_POS);
  const [sport, setSport] = useState<Sport | "">("");
  const [radiusKm, setRadiusKm] = useState(10);
  const [venues, setVenues] = useState<VenueView[] | null>(null);
  const { busy, error, run, setError } = useAction();
  const ownerHref = !user
    ? "/login"
    : me?.roles.includes("owner")
      ? "/owner/venues"
      : "/apply/owner";
  const header = (
    <div className={styles.headerInner}>
      <h1 className={styles.pageTitle}>Lapangan</h1>
      <ChipFilter
        label="Filter cabang olahraga"
        onChange={(value) => setSport(value as Sport | "")}
        options={[
          { value: "", label: "Semua cabang" },
          ...SPORTS.map((item) => ({ value: item, label: SPORT_LABEL[item] })),
        ]}
        value={sport}
      />
    </div>
  );
  const rightPanel = (
    <>
      <RightPanel title="Untuk pemilik lapangan">
        <p className={styles.muted}>
          Kelola lapangan yang sudah terdaftar atau ajukan lapangan baru.
        </p>
        <Link className={styles.panelAction} href={ownerHref}>
          Lapangan saya
        </Link>
      </RightPanel>
      <RightPanel title="Tips pencarian">
        <p className={styles.muted}>
          Cari kabupaten/kota atau pilih titik langsung di peta, lalu atur radius.
        </p>
      </RightPanel>
      <RightPanel title="Peminjaman lapangan">
        <p className={styles.muted}>
          Lihat contoh alur pengajuan dan persetujuan pemilik. Data di sana bersifat pratinjau.
        </p>
        <Link className={styles.panelAction} href="/venues/loans">
          Lihat permintaan
        </Link>
      </RightPanel>
    </>
  );

  async function search() {
    const result = await run(() =>
      venuesApi.searchVenues({ ...pos, radiusKm, sport: sport || undefined }),
    );
    if (result) setVenues(result);
  }

  return (
    <FeedShell activeNav="venues" header={header} rightPanel={rightPanel}>
      <section aria-label="Cari lapangan" className={mapStyles.searchCard}>
        <VenueMapPicker
          height={VENUE_MAP_HEIGHT}
          onChange={(position) => {
            setPos(position);
            setError(null);
          }}
          radiusKm={radiusKm}
          value={pos}
        />
        <div className={`${styles.filters} ${mapStyles.searchFilters}`}>
          <label className={styles.filterField}>
            Radius pencarian
            <select value={radiusKm} onChange={(event) => setRadiusKm(Number(event.target.value))}>
              {[5, 10, 25, 50, 100].map((distance) => (
                <option key={distance} value={distance}>
                  {distance} km
                </option>
              ))}
            </select>
          </label>
          <button
            className={styles.primaryAction}
            disabled={busy}
            onClick={() => void search()}
            type="button"
          >
            {busy ? "Mencari…" : "Cari lapangan"}
          </button>
        </div>
      </section>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {busy ? <Skeleton /> : null}
      {venues?.length === 0 ? (
        <EmptyState
          description="Coba ubah lokasi, radius, atau cabang olahraga."
          title="Tidak ada lapangan di sekitar sini"
        />
      ) : null}
      {venues?.map((venue) => (
        <VenueCard key={venue.id} venue={venue} userIsLoggedIn={Boolean(user)} />
      ))}
      {venues === null && !busy ? (
        <EmptyState
          description="Pilih lokasi dan filter, lalu cari lapangan di sekitarmu."
          title="Temukan lapangan"
        />
      ) : null}
    </FeedShell>
  );
}

function VenueCard({ venue, userIsLoggedIn }: { venue: VenueView; userIsLoggedIn: boolean }) {
  const activeCourts = venue.courts.filter((court) => court.active);
  const sports = [...new Set(activeCourts.map((court) => SPORT_LABEL[court.sport]))];
  const startingPrice = activeCourts.length
    ? Math.min(...activeCourts.map((court) => court.pricePerHour))
    : null;
  const detailHref = `/venues/${venue.id}`;
  const bookingHref = userIsLoggedIn ? detailHref : "/login";
  const initials = venue.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <ListingCard
      actions={
        <>
          <Link className={styles.secondaryAction} href={detailHref}>
            Lihat jadwal
          </Link>
          <Link className={styles.primaryAction} href={bookingHref}>
            Pinjam
          </Link>
        </>
      }
      avatar={initials}
      eyebrow={sports.join(" · ") || "Lapangan"}
      href={detailHref}
      meta={[
        { icon: "pin", label: venue.address ?? "Alamat belum tersedia" },
        { icon: "court", label: `${activeCourts.length} lapangan aktif` },
        ...(venue.distanceM !== undefined
          ? [
              {
                icon: "pin" as const,
                label: `${(venue.distanceM / 1000).toFixed(1)} km dari titik`,
              },
            ]
          : []),
      ]}
      price={
        startingPrice === null
          ? undefined
          : startingPrice === 0
            ? { value: "Gratis" }
            : { value: rupiah(startingPrice), caption: "mulai per jam" }
      }
      status={
        activeCourts.length
          ? { label: "Bisa dipinjam", tone: "success" }
          : { label: "Belum ada lapangan aktif", tone: "neutral" }
      }
      title={venue.name}
    />
  );
}

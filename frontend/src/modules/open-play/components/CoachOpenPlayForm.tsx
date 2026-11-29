"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote, useAction, useLoad } from "@/modules/payments";
import { venuesApi } from "@/modules/venues";
import { openPlayApi } from "../api";
import pageStyles from "@/components/feed/FeedPage.module.css";

// datetime-local menghasilkan waktu lokal tanpa zona; dikirim sebagai ISO dengan offset perangkat.
const toIso = (local: string) => new Date(local).toISOString();

export function CoachOpenPlayForm() {
  const router = useRouter();
  const [courtId, setCourtId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [quota, setQuota] = useState(8);
  const [price, setPrice] = useState(0);
  const venues = useLoad(() => venuesApi.listApproved());
  const courts = (venues.data ?? []).flatMap((venue) =>
    venue.courts.map((court) => ({ court, venue })),
  );
  const selectedCourt = courts.find(({ court }) => court.id === courtId);
  const { busy, error, run } = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const created = await run(() =>
      openPlayApi.create({
        courtId,
        startsAt: toIso(startsAt),
        endsAt: toIso(endsAt),
        quota,
        price,
      }),
    );
    if (created) router.push(`/coach/open-play/${created.id}`);
  }

  return (
    <form className={pageStyles.formCard} onSubmit={submit}>
      <p>
        Coach harus sudah menyewa lapangan (booking terkonfirmasi) untuk jam ini. Pilih nama
        lapangan di bawah; alamat akan ditampilkan setelah dipilih.
      </p>
      <label className={pageStyles.formField}>
        Nama lapangan
        <select
          value={courtId}
          onChange={(e) => setCourtId(e.target.value)}
          required
          disabled={venues.loading || courts.length === 0}
        >
          <option value="" disabled>
            {venues.loading ? "Memuat lapangan…" : "Pilih nama lapangan"}
          </option>
          {courts.map(({ court, venue }) => (
            <option key={court.id} value={court.id}>
              {venue.name} · {court.name}
            </option>
          ))}
        </select>
      </label>
      {selectedCourt ? (
        <p>
          <strong>Alamat:</strong> {selectedCourt.venue.address || "Alamat belum tersedia"}
        </p>
      ) : null}
      {!venues.loading && courts.length === 0 ? (
        <p>Belum ada lapangan disetujui dengan court aktif.</p>
      ) : null}
      <ErrorNote message={venues.error} />
      <label className={pageStyles.formField}>
        Mulai
        <input
          type="datetime-local"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
          required
        />
      </label>
      <label className={pageStyles.formField}>
        Selesai
        <input
          type="datetime-local"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
          required
        />
      </label>
      <label className={pageStyles.formField}>
        Kuota
        <input
          type="number"
          min={1}
          max={200}
          value={quota}
          onChange={(e) => setQuota(Number(e.target.value))}
          required
        />
      </label>
      <label className={pageStyles.formField}>
        Harga per peserta (rupiah, 0 = gratis)
        <input
          type="number"
          min={0}
          step={1000}
          value={price}
          onChange={(e) => setPrice(Number(e.target.value))}
          required
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? "Menyimpan…" : "Buat open play"}
      </button>
      <ErrorNote message={error} />
    </form>
  );
}

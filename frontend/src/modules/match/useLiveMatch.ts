"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api-client";
import type { RealtimeStatus } from "@/lib/realtime";
import { errorMessage } from "@/modules/payments";
import { matchApi } from "./api";
import type { LiveMessage, MatchView } from "./types";

interface Snapshot {
  match: MatchView;
  /** Waktu perangkat saat snapshot diterima. Dipakai menghitung selisih tanpa bergantung pada jam server. */
  receivedAt: number;
}

const POLL_MS = 15_000;

/** Pesan saat backend menolak akses ke match (403 FORBIDDEN atau WebSocket 4403). */
export const MATCH_FORBIDDEN_MESSAGE =
  "Kamu tidak punya akses ke pertandingan ini. Hanya Coach, pemain, dan peserta terkonfirmasi yang bisa melihatnya.";

/**
 * Status match + detik berjalan. Sumber utama WebSocket (tiket sekali pakai, sambung ulang otomatis
 * lewat lib/realtime.ts); polling 15 detik sebagai cadangan bila koneksi putus atau ditolak. Detik berjalan dihitung dari snapshot server terakhir, bukan dari jam perangkat.
 */
export function useLiveMatch(id: string) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [liveStatus, setLiveStatus] = useState<RealtimeStatus>("connecting");
  /** Id match yang ditolak backend (403). Disimpan per id supaya berganti match tidak membawa status lama. */
  const [forbiddenId, setForbiddenId] = useState<string | null>(null);
  const forbidden = forbiddenId === id;

  const apply = useCallback((match: MatchView) => setSnap({ match, receivedAt: Date.now() }), []);

  const refresh = useCallback(async () => {
    try {
      apply(await matchApi.get(id));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setForbiddenId(id);
      setError(errorMessage(e));
    }
  }, [id, apply]);

  useEffect(() => {
    // Ditolak: hentikan polling dan WebSocket (mengulang hanya menghasilkan 403 yang sama).
    if (forbidden) return;
    void refresh();
    const poll = window.setInterval(() => void refresh(), POLL_MS);
    const stopLive = matchApi.subscribeLive(
      id,
      (msg: LiveMessage) => {
        if (msg.type === "match" && msg.match.id === id) apply(msg.match);
      },
      (status) => {
        setLiveStatus(status);
        if (status === "forbidden") setForbiddenId(id);
      },
    );
    return () => {
      window.clearInterval(poll);
      stopLive();
    };
  }, [id, refresh, apply, forbidden]);

  const running = snap?.match.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [running]);

  const seconds = snap
    ? snap.match.elapsedSeconds + (running ? Math.max(0, Math.floor((now - snap.receivedAt) / 1000)) : 0)
    : 0;

  return { match: snap?.match ?? null, seconds, error, refresh, apply, loading: !snap && !error && !forbidden, liveStatus, forbidden };
}

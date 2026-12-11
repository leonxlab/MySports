"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api-client";
import type { RealtimeStatus } from "@/lib/realtime";
import { errorMessage } from "@/modules/payments";
import { scoringApi } from "./api";
import type { Scoreboard, ScoringLiveMessage } from "./types";

const POLL_MS = 15_000;

/** Pesan saat backend menolak akses ke match (403 FORBIDDEN atau WebSocket 4403). */
export const SCOREBOARD_FORBIDDEN_MESSAGE =
  "Kamu tidak punya akses ke pertandingan ini. Hanya Coach, pemain, dan peserta terkonfirmasi yang bisa melihat skornya.";

/**
 * Papan skor langsung. Sumber utama WebSocket kanal match (tiket sekali pakai, sambung ulang otomatis
 * lewat lib/realtime.ts); polling 15 detik sebagai cadangan bila koneksi putus atau ditolak. Skor dihitung di backend, bukan di sini.
 */
export function useScoreboard(matchId: string) {
  const [board, setBoard] = useState<Scoreboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveStatus, setLiveStatus] = useState<RealtimeStatus>("connecting");
  /** Id match yang ditolak backend (403). Disimpan per id supaya berganti match tidak membawa status lama. */
  const [forbiddenId, setForbiddenId] = useState<string | null>(null);
  const forbidden = forbiddenId === matchId;

  const refresh = useCallback(async () => {
    try {
      setBoard(await scoringApi.getScoreboard(matchId));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setForbiddenId(matchId);
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    // Ditolak: hentikan polling dan WebSocket (mengulang hanya menghasilkan 403 yang sama).
    if (forbidden) return;
    void refresh();
    const poll = window.setInterval(() => void refresh(), POLL_MS);
    const stopLive = scoringApi.subscribeLive(
      matchId,
      (msg: ScoringLiveMessage) => {
        if (msg.type === "score" && msg.scoreboard.matchId === matchId) setBoard(msg.scoreboard);
        if (msg.type === "suggestions") setBoard((b) => (b ? { ...b, suggestions: msg.suggestions } : b));
      },
      (status) => {
        setLiveStatus(status);
        if (status === "forbidden") setForbiddenId(matchId);
      },
    );
    return () => {
      window.clearInterval(poll);
      stopLive();
    };
  }, [matchId, refresh, forbidden]);

  return { board, error, loading, refresh, apply: setBoard, liveStatus, forbidden };
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { RealtimeStatus } from "@/lib/realtime";
import { errorMessage } from "@/modules/payments";
import { devicesApi } from "./api";
import type { DevicesLiveMessage, SessionView } from "./types";

const POLL_MS = 10_000;

/**
 * Status sesi dan device. WebSocket utama (tiket sekali pakai, sambung ulang otomatis lewat
 * lib/realtime.ts), polling 10 detik sebagai cadangan.
 */
export function useSessionLive(id: string | null) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<RealtimeStatus>("connecting");

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      setSession(await devicesApi.getSession(id));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void refresh();
    const poll = window.setInterval(() => void refresh(), POLL_MS);
    const stopLive = devicesApi.subscribeLive(
      id,
      (msg: DevicesLiveMessage) => {
        // Siaran tidak membawa kode pairing; pertahankan kode dari respons HTTP.
        if (msg.type === "session") setSession((prev) => ({ ...msg.session, code: prev?.code ?? null }));
      },
      setLiveStatus,
    );
    return () => {
      window.clearInterval(poll);
      stopLive();
    };
  }, [id, refresh]);

  return { session, error, setSession, refresh, liveStatus };
}

import { apiClient } from "@/lib/api-client";
import { connectRealtime, type RealtimeStatus } from "@/lib/realtime";
import type { Sport } from "@/modules/venues";
import type { CreateMatchBody, LiveMessage, MatchSettings, MatchSettingsPatch, MatchView } from "./types";

// Panggilan API modul match. Daftar endpoint: backend/src/modules/match/README.md
const control = (action: string) => (id: string) =>
  apiClient.request<MatchView>("POST", `/match/:id/${action}`, { params: { id } });

export const matchApi = {
  /** Nilai bawaan aturan per cabang [coach] */
  getDefaultSettings: (sport: Sport) =>
    apiClient.request<MatchSettings>("GET", "/match/defaults/:sport", { params: { sport } }),
  /** Buat match dari bracket match atau manual [coach] */
  create: (body: CreateMatchBody) => apiClient.request<MatchView>("POST", "/match", { body }),
  /** Detail dan status match */
  get: (id: string) => apiClient.request<MatchView>("GET", "/match/:id", { params: { id } }),
  /** Edit setting match, hanya sebelum dimulai */
  updateSettings: (id: string, body: MatchSettingsPatch) =>
    apiClient.request<MatchView>("PATCH", "/match/:id/settings", { params: { id }, body }),
  start: control("start"),
  pause: control("pause"),
  resume: control("resume"),
  finish: control("finish"),
  timeout: control("timeout"),
  hydration: control("hydration"),
  /**
   * Langganan WebSocket kanal match (timer dan status) dengan tiket sekali pakai dan sambung ulang
   * otomatis (lib/realtime.ts). Mengembalikan fungsi berhenti.
   */
  subscribeLive: (id: string, onMessage: (msg: LiveMessage) => void, onStatus?: (status: RealtimeStatus) => void) =>
    connectRealtime({
      channel: `match:${id}`,
      path: `/match/${encodeURIComponent(id)}/live`,
      // Bentuk pesan ditentukan backend (match/types.ts LiveMessage); pemanggil tetap memeriksa `type`.
      onMessage: (msg) => onMessage(msg as LiveMessage),
      onStatus,
    }),
};

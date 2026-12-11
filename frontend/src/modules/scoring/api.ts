import { apiClient } from "@/lib/api-client";
import { connectRealtime, type RealtimeStatus } from "@/lib/realtime";
import type {
  AddEventBody,
  AddEventResult,
  Foul,
  MatchStats,
  PlayerPointsBody,
  ReviewEventBody,
  Scoreboard,
  ScoringLiveMessage,
  UserSportStats,
} from "./types";

// Panggilan API modul scoring. Daftar endpoint: backend/src/modules/scoring/README.md
export const scoringApi = {
  /** Statistik pemain per cabang */
  getUserStats: (userId: string) =>
    apiClient.request<UserSportStats[]>("GET", "/scoring/users/:userId/stats", { params: { userId } }),
  /** Papan skor dan antrean usulan AI */
  getScoreboard: (matchId: string) => apiClient.request<Scoreboard>("GET", "/scoring/:matchId", { params: { matchId } }),
  /** Reset papan skor dengan menandai semua kejadian aktif sebagai voided. */
  resetScoreboard: (matchId: string) =>
    apiClient.request<Scoreboard>("POST", "/scoring/:matchId/reset", { params: { matchId } }),
  /** Statistik match per pemain */
  getMatchStats: (matchId: string) =>
    apiClient.request<MatchStats>("GET", "/scoring/:matchId/stats", { params: { matchId } }),
  /** Input skor manual [coach] */
  addScoreEvent: (matchId: string, body: AddEventBody) =>
    apiClient.request<AddEventResult>("POST", "/scoring/:matchId/events", { params: { matchId }, body }),
  /** Catat pelanggaran [coach] */
  addFoul: (matchId: string, body: { playerId: string; kind?: string }) =>
    apiClient.request<Foul>("POST", "/scoring/:matchId/fouls", { params: { matchId }, body }),
  /** Isi atau koreksi poin peserta [coach] */
  setPlayerPoints: (matchId: string, playerId: string, body: PlayerPointsBody) =>
    apiClient.request<MatchStats>("PUT", "/scoring/:matchId/players/:playerId/points", {
      params: { matchId, playerId },
      body,
    }),
  /** Konfirmasi atau koreksi usulan AI [coach] */
  reviewScoreEvent: (eventId: string, body: ReviewEventBody) =>
    apiClient.request<Scoreboard>("PATCH", "/scoring/events/:eventId", { params: { eventId }, body }),
  /** Batalkan kejadian skor [coach] */
  voidScoreEvent: (eventId: string) =>
    apiClient.request<Scoreboard>("DELETE", "/scoring/events/:eventId", { params: { eventId } }),
  /**
   * Langganan WebSocket kanal match (skor) dengan tiket sekali pakai dan sambung ulang otomatis
   * (lib/realtime.ts). Mengembalikan fungsi berhenti.
   */
  subscribeLive: (
    matchId: string,
    onMessage: (msg: ScoringLiveMessage) => void,
    onStatus?: (status: RealtimeStatus) => void,
  ) =>
    connectRealtime({
      channel: `match:${matchId}`,
      path: `/match/${encodeURIComponent(matchId)}/live`,
      // Bentuk pesan ditentukan backend (scoring/types.ts ScoringLiveMessage); pemanggil tetap memeriksa `type`.
      onMessage: (msg) => onMessage(msg as ScoringLiveMessage),
      onStatus,
    }),
};

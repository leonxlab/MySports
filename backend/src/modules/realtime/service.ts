import { randomBytes } from "node:crypto";
import type { AppContext } from "../../core/context";
import { AppError } from "../../core/errors";
import { type AttemptLimiter, createPostgresAttemptLimiter } from "../../core/rate-limit";
import { hashRealtimeTicket } from "../../core/realtime";

/** Umur tiket WebSocket. Cukup untuk minta tiket lalu langsung membuka koneksi. */
export const TICKET_TTL_SECONDS = 60;

/**
 * Batas penerbitan tiket per user. Tiap tiket = satu baris di realtime_tickets yang baru bisa
 * dibersihkan sejam setelah kedaluwarsa, jadi tanpa batas satu akun bisa membengkakkan tabel.
 * 60/menit: frontend membuka sampai 3 socket per halaman, dan saat server restart tiap socket
 * menyambung ulang dengan backoff 0,5-1 dtk, 1-2 dtk, 2-4 dtk, ... (sekitar 8 tiket per socket di
 * menit pertama). 60 cukup untuk 2 tab sekaligus plus muat ulang halaman, tetapi tetap membatasi
 * pertumbuhan tabel dari satu akun.
 */
export const TICKET_LIMIT_SCOPE = "realtime:ticket";
export const TICKET_LIMIT_MAX = 60;
export const TICKET_LIMIT_WINDOW_MS = 60_000;

/** Lama tunggu untuk pesan 429 (pola sama dengan devices): "45 detik" atau "2 menit", minimal 1 detik. */
export function formatRetryWait(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  return s < 60 ? `${s} detik` : `${Math.ceil(s / 60)} menit`;
}

export interface RealtimeTicket {
  ticket: string;
  expiresAt: string;
}

function pgCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

export interface RealtimeServiceDeps {
  limiter: AttemptLimiter;
}

export function createRealtimeService(ctx: AppContext, deps?: Partial<RealtimeServiceDeps>) {
  const { supabase } = ctx;
  const limiter =
    deps?.limiter ??
    createPostgresAttemptLimiter(supabase, {
      scope: TICKET_LIMIT_SCOPE,
      max: TICKET_LIMIT_MAX,
      windowMs: TICKET_LIMIT_WINDOW_MS,
    });

  return {
    /**
     * Terbitkan tiket sekali pakai untuk satu kanal. Di sini hanya dicek login + format kanal;
     * hak akses ke kanal dicek sekali saat connect (liveRoute options.authorize) dengan data terbaru.
     * Yang disimpan hanya sha256 tiket; tiket polos hanya dikembalikan ke pemohon.
     */
    async issueTicket(userId: string, channel: string): Promise<RealtimeTicket> {
      // Dicek dan dicatat atomik sebelum insert. Error database diteruskan (fail-closed).
      const allowed = await limiter.consume(userId);
      if (!allowed.allowed) {
        throw new AppError(
          429,
          "TOO_MANY_REQUESTS",
          `Terlalu banyak permintaan siaran langsung, coba lagi dalam ${formatRetryWait(allowed.retryAfterSeconds)}`,
        );
      }
      const ticket = randomBytes(32).toString("base64url");
      const { data, error } = await supabase.rpc("realtime_ticket_issue", {
        p_token_hash: hashRealtimeTicket(ticket),
        p_user_id: userId,
        p_channel: channel,
        p_ttl_seconds: TICKET_TTL_SECONDS,
      });
      if (error) {
        // user_id mereferensikan profiles: akun yang belum bootstrap profil belum bisa memakai realtime
        if (pgCode(error) === "23503") {
          throw new AppError(409, "PROFILE_REQUIRED", "Lengkapi profil dulu sebelum memakai siaran langsung");
        }
        throw error;
      }
      if (typeof data !== "string") throw new Error("realtime_ticket_issue tidak mengembalikan expires_at");
      return { ticket, expiresAt: new Date(data).toISOString() };
    },
  };
}

export type RealtimeTicketsService = ReturnType<typeof createRealtimeService>;

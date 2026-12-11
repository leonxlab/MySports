import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Pembatas percobaan bersama (audit B9). Status disimpan di Postgres (tabel `core_rate_limits`,
 * migrasi 20261205090200_core_rate_limits.sql) supaya berlaku di semua isolate Cloudflare Workers.
 *
 * Model sliding window: paling banyak `max` percobaan per key dalam `windowMs` terakhir.
 * `consume` mengecek dan mencatat secara atomik di satu panggilan SQL, jadi permintaan paralel
 * tidak bisa melewati batas. Bila percobaan ternyata sah (mis. kode benar), panggil `refund` untuk
 * mengembalikan satu percobaan itu saja. Hitungan TIDAK dikosongkan: kalau satu percobaan benar
 * menghapus semua hitungan, user yang tahu satu kode valid bisa menebak tanpa batas
 * (9 salah, 1 benar, ulangi). Dengan refund, hanya percobaan gagal yang terhitung.
 *
 * Error database diteruskan ke pemanggil (fail-closed): permintaan gagal, tidak diloloskan diam-diam.
 */
export interface RateLimitDecision {
  allowed: boolean;
  /** Detik sampai percobaan berikutnya diizinkan; 0 bila `allowed`. */
  retryAfterSeconds: number;
}

export interface AttemptLimiter {
  /** Cek batas lalu catat satu percobaan bila masih diizinkan. Percobaan yang ditolak tidak dicatat. */
  consume(key: string): Promise<RateLimitDecision>;
  /** Kembalikan satu percobaan yang sudah dicatat `consume` (hapus hit terbaru key ini). */
  refund(key: string): Promise<void>;
}

export interface AttemptLimiterOptions {
  /** Awalan key, mis. "devices:join". Memisahkan limiter antar fitur di tabel yang sama. */
  scope: string;
  max: number;
  windowMs: number;
}

/** Panjang maksimal key di tabel (cek di migrasi). */
export const RATE_LIMIT_KEY_MAX = 200;

const consumeRows = z
  .array(z.object({ allowed: z.boolean(), retry_after_seconds: z.number().int().nonnegative() }))
  .length(1);

export function rateLimitKey(scope: string, key: string): string {
  const full = `${scope}:${key}`;
  if (scope.length === 0 || key.length === 0 || full.length > RATE_LIMIT_KEY_MAX) {
    throw new Error(`Key rate limit tidak valid: panjang ${full.length}`);
  }
  return full;
}

export function createPostgresAttemptLimiter(
  db: Pick<SupabaseClient, "rpc">,
  options: AttemptLimiterOptions,
): AttemptLimiter {
  if (!Number.isInteger(options.max) || options.max < 1) {
    throw new Error("max rate limit harus bilangan bulat >= 1");
  }
  if (!Number.isFinite(options.windowMs) || options.windowMs < 1000) {
    throw new Error("windowMs rate limit minimal 1000");
  }
  const windowSeconds = Math.ceil(options.windowMs / 1000);

  return {
    async consume(key) {
      const { data, error } = await db.rpc("core_rate_limit_consume", {
        p_key: rateLimitKey(options.scope, key),
        p_max: options.max,
        p_window_seconds: windowSeconds,
      });
      if (error) throw error;
      const parsed = consumeRows.safeParse(data);
      if (!parsed.success) {
        throw new Error("Balasan core_rate_limit_consume tidak sesuai bentuk yang diharapkan");
      }
      const row = parsed.data[0]!;
      return { allowed: row.allowed, retryAfterSeconds: row.allowed ? 0 : row.retry_after_seconds };
    },

    async refund(key) {
      const { error } = await db.rpc("core_rate_limit_refund", {
        p_key: rateLimitKey(options.scope, key),
      });
      if (error) throw error;
    },
  };
}

import { randomInt } from "node:crypto";

/**
 * Kode sesi pairing: pendek, tanpa karakter yang mudah tertukar (0/O, 1/I/L), acak kriptografis.
 * 31 karakter ^ 6 = sekitar 887 juta kombinasi; dengan batas percobaan per user, tebakan acak tidak praktis.
 */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 6;
/** TODO(decision): masa berlaku kode. Cukup untuk setup kamera sebelum match. */
export const CODE_TTL_MINUTES = 30;

export function generateSessionCode(rand: (max: number) => number = randomInt): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return code;
}

/** Normalisasi input pengguna: huruf besar, buang spasi dan tanda hubung. */
export function normalizeSessionCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isValidSessionCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}

/**
 * Batas percobaan kode salah per user: 10 kali dalam 10 menit (sliding window).
 * Hitungan disimpan di Postgres lewat core/rate-limit.ts supaya berlaku di semua isolate Worker (audit B9).
 */
export const JOIN_MAX_FAILURES = 10;
export const JOIN_WINDOW_MS = 10 * 60 * 1000;
export const JOIN_LIMIT_SCOPE = "devices:join";

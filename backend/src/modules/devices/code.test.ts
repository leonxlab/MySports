import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  generateSessionCode,
  isValidSessionCode,
  JOIN_LIMIT_SCOPE,
  JOIN_MAX_FAILURES,
  JOIN_WINDOW_MS,
  normalizeSessionCode,
} from "./code";

describe("kode sesi", () => {
  it("panjang tetap dan hanya memakai alfabet tanpa karakter membingungkan", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateSessionCode();
      expect(code).toHaveLength(CODE_LENGTH);
      expect(isValidSessionCode(code)).toBe(true);
    }
    for (const c of "01OIL") expect(CODE_ALPHABET).not.toContain(c);
  });

  it("deterministik dengan sumber acak tiruan", () => {
    expect(generateSessionCode(() => 0)).toBe("222222");
  });

  it("normalisasi input pengguna", () => {
    expect(normalizeSessionCode(" ab3-c4d ")).toBe("AB3C4D");
    expect(isValidSessionCode("AB0C4D")).toBe(false);
    expect(isValidSessionCode("AB3C4")).toBe(false);
  });
});

// Limiter memori (AttemptLimiter) dihapus karena tidak berlaku di Cloudflare Workers (audit B9).
// Perilaku limiter dites di core/rate-limit.test.ts dan service.test.ts; di sini hanya angka batasnya.
describe("batas percobaan kode", () => {
  it("tetap 10 kode salah per 10 menit per user", () => {
    expect(JOIN_MAX_FAILURES).toBe(10);
    expect(JOIN_WINDOW_MS).toBe(10 * 60 * 1000);
    expect(JOIN_LIMIT_SCOPE).toBe("devices:join");
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import type { Env } from "../src/config/env";
import { createAuthOtpService, MIN_OTP_PEPPER_LENGTH } from "../src/modules/auth-otp/service";
import { createFakeSupabase } from "./fakeSupabase";
import { testEnv } from "./helpers";
import { TestRealtimeHub } from "./realtime-hub";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const MAX_ATTEMPTS = 5;
const EMAIL = "ada@b.co";
const CODE = "123456";

type Row = Record<string, unknown>;

/**
 * Supabase tiruan untuk verify: satu kode aktif (hash cocok dengan CODE) +
 * RPC `auth_otp_reserve_attempt` yang meniru fungsi SQL di migrasi
 * 20261205090000: UPDATE bersyarat atomik (di JS, handler sinkron = satu
 * pernyataan yang mengunci baris), kembalikan attempts baru atau null.
 */
function otpSupabase(
  opts: { existingUser?: boolean; env?: Pick<Env, "OTP_PEPPER" | "SUPABASE_SERVICE_ROLE_KEY">; row?: Row } = {},
) {
  const env = opts.env ?? testEnv;
  const pepper = env.OTP_PEPPER || env.SUPABASE_SERVICE_ROLE_KEY.slice(0, 32);
  let reservedOk = 0;
  const fake = createFakeSupabase(
    {
      auth_otp_codes: [
        {
          id: "otp-1",
          email: EMAIL,
          purpose: "login",
          code_hash: sha256(`${CODE}|${EMAIL}|${pepper}`),
          attempts: 0,
          requested_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
          consumed_at: null,
          ...opts.row,
        },
      ],
    },
    {
      auth_otp_reserve_attempt: (args) => {
        const now = new Date().toISOString();
        const row = (fake.tables.auth_otp_codes ?? []).find(
          (r) =>
            r.id === args.p_code_id &&
            r.consumed_at === null &&
            (r.expires_at as string) > now &&
            (r.attempts as number) < (args.p_max_attempts as number),
        );
        if (!row) return null;
        row.attempts = (row.attempts as number) + 1;
        reservedOk += 1;
        return row.attempts;
      },
    },
  );
  const generateLink = vi.fn(async () => ({
    data: { properties: { hashed_token: "hashed-token-1" } },
    error: null,
  }));
  const supabase = {
    ...fake.db,
    auth: {
      admin: {
        async createUser({ email: e }: { email: string }) {
          if (opts.existingUser) {
            return { data: null, error: { message: "User already registered" } };
          }
          return { data: { user: { id: "u1", email: e } }, error: null };
        },
        generateLink,
      },
    },
  } as unknown as SupabaseClient;
  return { supabase, fake, generateLink, reservedOk: () => reservedOk };
}

async function buildOtpApp(supabase: SupabaseClient, env: Env = testEnv) {
  const app = await buildApp({ env, supabase, realtime: new TestRealtimeHub() });
  await app.ready();
  return app;
}

describe("auth-otp", () => {
  let app: Awaited<ReturnType<typeof buildOtpApp>>;
  beforeAll(async () => {
    app = await buildOtpApp(otpSupabase().supabase);
  });
  afterAll(() => app.close());

  it("menolak email tidak valid", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth-otp/request",
      payload: { email: "bukan-email", purpose: "login" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("menolak kode bukan 6 digit", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth-otp/verify",
      payload: { email: "a@b.co", purpose: "login", code: "12ab" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("endpoint verify tanpa kode tersimpan menjawab 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth-otp/verify",
      payload: { email: "a@b.co", purpose: "login", code: "123456" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("verify signup dengan email sudah terdaftar menjawab 409", async () => {
    const app2 = await buildOtpApp(
      otpSupabase({ existingUser: true, row: { purpose: "signup" } }).supabase,
    );
    try {
      const res = await app2.inject({
        method: "POST",
        url: "/api/v1/auth-otp/verify",
        payload: { email: EMAIL, purpose: "signup", code: CODE },
      });
      expect(res.statusCode).toBe(409);
    } finally {
      await app2.close();
    }
  });
});

// Regresi audit B1: percobaan dipesan atomik sebelum hash dibandingkan.
describe("auth-otp verify atomik (B1)", () => {
  it("kode benar dengan login menghasilkan token magic link dan menandai terpakai", async () => {
    const db = otpSupabase();
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    const res = await service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined);
    expect(res.redirect_url).toContain("token_hash=hashed-token-1");
    expect(db.fake.tables.auth_otp_codes?.[0]?.consumed_at).toEqual(expect.any(String));
    expect(db.fake.tables.auth_otp_codes?.[0]?.attempts).toBe(1);
  });

  it("tebakan salah paralel tidak bisa melewati batas 5, walau kode benar ada di antaranya", async () => {
    const db = otpSupabase();
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    // 30 tebakan paralel; kode benar ada di urutan ke-13 (setelah 5 tebakan salah pertama).
    const guesses = Array.from({ length: 30 }, (_, i) => (i === 12 ? CODE : String(900_000 + i)));
    const results = await Promise.allSettled(
      guesses.map((code) => service.verify({ email: EMAIL, purpose: "login", code }, undefined)),
    );

    expect(results.every((r) => r.status === "rejected")).toBe(true);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({ status: 401 });
    }
    // Semua 30 request lolos tahap select, tapi hanya 5 pemesanan percobaan yang diizinkan.
    expect(db.fake.rpcCalls.filter((c) => c.name === "auth_otp_reserve_attempt")).toHaveLength(30);
    expect(db.reservedOk()).toBe(MAX_ATTEMPTS);
    // Kode benar ditolak karena batas sudah habis; tidak ada sesi yang dibuat.
    expect(db.generateLink).not.toHaveBeenCalled();
    const wrongCount = results.filter(
      (r) => r.status === "rejected" && (r.reason as Error).message === "Kode salah",
    ).length;
    expect(wrongCount).toBe(MAX_ATTEMPTS);
    // Kode habis setelah percobaan ke-5. Barisnya sengaja dipertahankan (tidak dihapus)
    // supaya tetap dihitung cooldown dan batas kirim per jam; reserve_attempt menolak sisanya.
    expect(db.fake.tables.auth_otp_codes).toHaveLength(1);
    expect(db.fake.tables.auth_otp_codes?.[0]).toMatchObject({ attempts: MAX_ATTEMPTS, consumed_at: null });
  });

  it("setelah 5 tebakan salah berurutan, kode benar tetap ditolak", async () => {
    const db = otpSupabase();
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      await expect(
        service.verify({ email: EMAIL, purpose: "login", code: "000000" }, undefined),
      ).rejects.toMatchObject({ status: 401, message: "Kode salah" });
    }
    await expect(
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
    ).rejects.toMatchObject({ status: 401 });
    expect(db.generateLink).not.toHaveBeenCalled();
  });

  it("baris dengan attempts sudah di batas ditolak tanpa membandingkan hash", async () => {
    const db = otpSupabase({ row: { attempts: MAX_ATTEMPTS } });
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    await expect(
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
    ).rejects.toMatchObject({ status: 401, message: "Terlalu banyak percobaan salah. Minta kode baru." });
    expect(db.generateLink).not.toHaveBeenCalled();
  });

  it("kode kedaluwarsa ditolak", async () => {
    const db = otpSupabase({ row: { expires_at: new Date(Date.now() - 1000).toISOString() } });
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    await expect(
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
    ).rejects.toMatchObject({ status: 401, message: "Kode sudah kedaluwarsa. Minta kode baru." });
  });

  it("kode yang sama tidak bisa dipakai dua kali oleh request paralel", async () => {
    const db = otpSupabase();
    const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
    const results = await Promise.allSettled([
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
    ]);
    // Keduanya lolos select dan pemesanan percobaan; hanya UPDATE bersyarat
    // consumed_at is null yang memisahkan pemenangnya.
    expect(db.reservedOk()).toBe(2);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ status: 401 });
    expect(db.generateLink).toHaveBeenCalledTimes(1);
  });

  it("gagal RPC dilaporkan sebagai 500, bukan dianggap lolos", async () => {
    const db = otpSupabase();
    const broken = {
      ...db.supabase,
      rpc: async () => ({ data: null, error: { message: "function does not exist" } }),
    } as unknown as SupabaseClient;
    const service = createAuthOtpService({ env: testEnv, supabase: broken });
    await expect(
      service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
    ).rejects.toMatchObject({ status: 500, code: "OTP_LOOKUP_FAILED" });
    expect(db.generateLink).not.toHaveBeenCalled();
  });
});

/**
 * Supabase tiruan untuk siklus request -> verify: tabel kosong, default kolom
 * meniru migrasi (attempts 0, consumed_at null, requested_at now() mengikuti jam
 * sistem yang bisa dimajukan vi.setSystemTime), plus RPC reserve_attempt.
 */
function lifecycleSupabase() {
  let reservedOk = 0;
  const fake = createFakeSupabase(
    { auth_otp_codes: [] },
    {
      auth_otp_reserve_attempt: (args) => {
        const now = new Date().toISOString();
        const row = (fake.tables.auth_otp_codes ?? []).find(
          (r) =>
            r.id === args.p_code_id &&
            r.consumed_at === null &&
            (r.expires_at as string) > now &&
            (r.attempts as number) < (args.p_max_attempts as number),
        );
        if (!row) return null;
        row.attempts = (row.attempts as number) + 1;
        reservedOk += 1;
        return row.attempts;
      },
    },
    {
      auth_otp_codes: {
        attempts: 0,
        consumed_at: null,
        // getter dievaluasi saat spread di insert -> meniru default now() per baris
        get requested_at() {
          return new Date().toISOString();
        },
      },
    },
  );
  return { fake, supabase: fake.db as unknown as SupabaseClient, reservedOk: () => reservedOk };
}

/** Ambil kode dari log mode dev (RESEND_API_KEY kosong di luar production). */
function lastLoggedCode(warnSpy: { mock: { calls: unknown[][] } }): string {
  const line = [...warnSpy.mock.calls].reverse().find((c) => String(c[0]).includes("kode untuk"));
  const code = String(line?.[0] ?? "").match(/(\d{6})$/)?.[1];
  if (!code) throw new Error("kode OTP tidak ditemukan di log");
  return code;
}

const wrongGuess = (code: string) => (code === "000000" ? "111111" : "000000");

// Regresi review B1: kode yang habis percobaan / kode lama tidak boleh dihapus, karena
// cooldown dan batas kirim per jam menghitung baris; tanpa itu tebakan tak terbatas.
describe("auth-otp batas tebakan lintas siklus request (B1 lanjutan)", () => {
  it("request -> 5 tebakan salah -> request lagi kena cooldown 429", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const db = lifecycleSupabase();
      const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
      await service.request({ email: EMAIL, purpose: "login" }, "1.2.3.4");
      const code = lastLoggedCode(warnSpy);
      for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
        await expect(
          service.verify({ email: EMAIL, purpose: "login", code: wrongGuess(code) }, "1.2.3.4"),
        ).rejects.toMatchObject({ status: 401, message: "Kode salah" });
      }
      await expect(
        service.request({ email: EMAIL, purpose: "login" }, "1.2.3.4"),
      ).rejects.toMatchObject({ status: 429, code: "OTP_COOLDOWN" });
      // Baris yang habis percobaan tetap ada dan tetap terkunci.
      expect(db.fake.tables.auth_otp_codes).toHaveLength(1);
      expect(db.fake.tables.auth_otp_codes?.[0]).toMatchObject({ attempts: MAX_ATTEMPTS });
      await expect(
        service.verify({ email: EMAIL, purpose: "login", code }, "1.2.3.4"),
      ).rejects.toMatchObject({ status: 401 });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("melewati cooldown tetap kena batas 5 kirim per email per jam (maks 25 tebakan)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-06T10:00:00.000Z"));
      const db = lifecycleSupabase();
      const service = createAuthOtpService({ env: testEnv, supabase: db.supabase });
      let sent = 0;
      let lastError: unknown = null;
      for (let cycle = 0; cycle < 12; cycle += 1) {
        try {
          await service.request({ email: EMAIL, purpose: "login" }, `10.0.0.${cycle}`);
        } catch (err) {
          lastError = err;
          break;
        }
        sent += 1;
        const code = lastLoggedCode(warnSpy);
        for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
          await expect(
            service.verify({ email: EMAIL, purpose: "login", code: wrongGuess(code) }, undefined),
          ).rejects.toMatchObject({ status: 401 });
        }
        vi.setSystemTime(new Date(Date.now() + 61_000)); // lewati cooldown 60 detik
      }
      expect(sent).toBe(5);
      expect(lastError).toMatchObject({ status: 429, code: "OTP_LIMIT_EMAIL" });
      expect(db.reservedOk()).toBe(5 * MAX_ATTEMPTS);
      // Kode lama dihanguskan dengan UPDATE (consumed_at/expires_at), bukan DELETE.
      const rows = db.fake.tables.auth_otp_codes ?? [];
      expect(rows).toHaveLength(5);
      expect(rows.filter((r) => r.consumed_at === null)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      warnSpy.mockRestore();
    }
  });

  it("request baru menghanguskan kode lama: kode lama tidak bisa dipakai lagi", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-06T10:00:00.000Z"));
      const db = lifecycleSupabase();
      const generateLink = vi.fn(async () => ({
        data: { properties: { hashed_token: "hashed-token-1" } },
        error: null,
      }));
      const supabase = {
        ...db.fake.db,
        auth: { admin: { generateLink } },
      } as unknown as SupabaseClient;
      const service = createAuthOtpService({ env: testEnv, supabase });
      await service.request({ email: EMAIL, purpose: "login" }, undefined);
      const oldCode = lastLoggedCode(warnSpy);
      vi.setSystemTime(new Date(Date.now() + 61_000));
      await service.request({ email: EMAIL, purpose: "login" }, undefined);
      const newCode = lastLoggedCode(warnSpy);
      if (oldCode !== newCode) {
        await expect(
          service.verify({ email: EMAIL, purpose: "login", code: oldCode }, undefined),
        ).rejects.toMatchObject({ status: 401 });
      }
      const res = await service.verify({ email: EMAIL, purpose: "login", code: newCode }, undefined);
      expect(res.created).toBe(false);
      expect(generateLink).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      warnSpy.mockRestore();
    }
  });
});

// Regresi review B14: production tanpa RESEND_API_KEY tidak boleh menulis kode OTP ke log.
describe("auth-otp RESEND_API_KEY di production", () => {
  const prodEnv = (resendKey: string): Env => ({
    ...testEnv,
    APP_ENV: "production",
    OTP_PEPPER: "p".repeat(MIN_OTP_PEPPER_LENGTH),
    RESEND_API_KEY: resendKey,
  });

  it("tanpa RESEND_API_KEY: request menjawab 503 OTP_NOT_CONFIGURED, tanpa DB dan tanpa log kode", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const db = lifecycleSupabase();
      const service = createAuthOtpService({ env: prodEnv(""), supabase: db.supabase });
      for (let i = 0; i < 2; i += 1) {
        await expect(
          service.request({ email: EMAIL, purpose: "login" }, "1.2.3.4"),
        ).rejects.toMatchObject({ status: 503, code: "OTP_NOT_CONFIGURED" });
      }
      expect(db.fake.tables.auth_otp_codes).toHaveLength(0);
      expect(warnSpy.mock.calls.some((c) => String(c[0]).includes("kode untuk"))).toBe(false);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0]?.[0])).toContain("RESEND_API_KEY");
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("dengan RESEND_API_KEY: kode dikirim lewat Resend, tidak ditulis ke log", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const db = lifecycleSupabase();
      const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
      const service = createAuthOtpService({ env: prodEnv("re_live_key"), supabase: db.supabase, fetchImpl });
      await expect(service.request({ email: EMAIL, purpose: "login" }, "1.2.3.4")).resolves.toEqual({ sent: true });
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(db.fake.tables.auth_otp_codes).toHaveLength(1);
      expect(warnSpy.mock.calls.some((c) => String(c[0]).includes("kode untuk"))).toBe(false);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

// Regresi audit B14: pepper wajib di production, tanpa mematikan boot app.
describe("auth-otp OTP_PEPPER di production (B14)", () => {
  const prodEnv = (pepper: string): Env => ({ ...testEnv, APP_ENV: "production", OTP_PEPPER: pepper });

  it.each(["", "x".repeat(MIN_OTP_PEPPER_LENGTH - 1)])(
    "pepper %# tidak valid: request dan verify menjawab 503 OTP_NOT_CONFIGURED tanpa menyentuh DB",
    async (pepper) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const db = otpSupabase();
        const service = createAuthOtpService({ env: prodEnv(pepper), supabase: db.supabase });
        await expect(
          service.request({ email: EMAIL, purpose: "login" }, "1.2.3.4"),
        ).rejects.toMatchObject({ status: 503, code: "OTP_NOT_CONFIGURED" });
        await expect(
          service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
        ).rejects.toMatchObject({ status: 503, code: "OTP_NOT_CONFIGURED" });
        expect(db.fake.rpcCalls).toHaveLength(0);
        expect(db.fake.tables.auth_otp_codes).toHaveLength(1);
        expect(errorSpy).toHaveBeenCalledTimes(1);
      } finally {
        errorSpy.mockRestore();
      }
    },
  );

  it("app tetap boot di production tanpa pepper; endpoint OTP menjawab 503 format {error}", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const app = await buildOtpApp(otpSupabase().supabase, prodEnv(""));
    try {
      const health = await app.inject({ method: "GET", url: "/health" });
      expect(health.statusCode).toBe(200);
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/auth-otp/request",
        payload: { email: EMAIL, purpose: "login" },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: { code: "OTP_NOT_CONFIGURED" } });
    } finally {
      await app.close();
      errorSpy.mockRestore();
    }
  });

  it("pepper >= 32 karakter di production dipakai untuk hash", async () => {
    const pepper = "p".repeat(MIN_OTP_PEPPER_LENGTH);
    const env = prodEnv(pepper);
    const db = otpSupabase({ env });
    const service = createAuthOtpService({ env, supabase: db.supabase });
    const res = await service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined);
    expect(res.created).toBe(false);
  });

  it("production tidak jatuh ke potongan service-role key", async () => {
    // Kode di-hash dengan fallback lama (potongan service-role key); production harus menolak.
    const env: Env = { ...prodEnv(""), SUPABASE_SERVICE_ROLE_KEY: "s".repeat(64) };
    const db = otpSupabase({ env: { OTP_PEPPER: "", SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY } });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const service = createAuthOtpService({ env, supabase: db.supabase });
      await expect(
        service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined),
      ).rejects.toMatchObject({ status: 503, code: "OTP_NOT_CONFIGURED" });
      expect(db.generateLink).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("di luar production pepper kosong memakai fallback dengan satu peringatan", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const env: Env = { ...testEnv, APP_ENV: "staging", OTP_PEPPER: "" };
      const db = otpSupabase({ env });
      const service = createAuthOtpService({ env, supabase: db.supabase });
      await expect(
        service.verify({ email: EMAIL, purpose: "login", code: "000000" }, undefined),
      ).rejects.toMatchObject({ status: 401 });
      const res = await service.verify({ email: EMAIL, purpose: "login", code: CODE }, undefined);
      expect(res.created).toBe(false);
      const pepperWarnings = warnSpy.mock.calls.filter((c) => String(c[0]).includes("OTP_PEPPER kosong"));
      expect(pepperWarnings).toHaveLength(1);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe("auth-otp rate limit (unit service)", () => {
  function countdownSupabase(results: unknown[]) {
    let call = 0;
    return {
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          is() {
            return this;
          },
          gte() {
            return this;
          },
          order() {
            return this;
          },
          limit() {
            const idx = Math.min(call, results.length - 1);
            call += 1;
            return Promise.resolve(results[idx]);
          },
          delete() {
            return this;
          },
          update() {
            return this;
          },
          insert() {
            return { error: null };
          },
        };
      },
    } as unknown as SupabaseClient;
  }

  it("cooldown 60 detik menolak permintaan kedua", async () => {
    const now = new Date().toISOString();
    // urutan query di request(): cooldown → count email → (count IP bila ip) — keduanya tanpa ip
    const supabase = countdownSupabase([
      { data: [{ requested_at: now }], error: null }, // call 1: cooldown kena
      { data: [], error: null }, // fallback: count email
      { data: [], error: null }, // fallback: count IP
    ]);
    const service = createAuthOtpService({ env: testEnv, supabase });
    await expect(
      service.request({ email: "x@y.co", purpose: "login" }, undefined),
    ).rejects.toMatchObject({ status: 429, code: "OTP_COOLDOWN" });
  });

  it("RESEND_API_KEY kosong tidak melempar (mode dev log)", async () => {
    const supabase = countdownSupabase([{ data: [], error: null }]);
    const service = createAuthOtpService({ env: testEnv, supabase });
    const res = await service.request({ email: "dev@y.co", purpose: "signup" }, undefined);
    expect(res.sent).toBe(true);
  });

  it("mengirim OTP melalui Resend HTTP API", async () => {
    const supabase = countdownSupabase([{ data: [], error: null }]);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const service = createAuthOtpService({
      env: { ...testEnv, RESEND_API_KEY: "re_test_key" },
      supabase,
      fetchImpl,
    });

    await service.request({ email: "dev@y.co", purpose: "signup" }, undefined);

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer re_test_key" }),
      }),
    );
    const requestBody = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(requestBody).toMatchObject({
      from: testEnv.RESEND_FROM_EMAIL,
      to: ["dev@y.co"],
      subject: "Kode daftar Peluit",
    });
  });

  it("melaporkan kegagalan HTTP Resend, tidak menganggap email terkirim", async () => {
    const supabase = countdownSupabase([{ data: [], error: null }]);
    const service = createAuthOtpService({
      env: { ...testEnv, RESEND_API_KEY: "re_test_key" },
      supabase,
      fetchImpl: async () => new Response(null, { status: 403 }),
    });

    await expect(
      service.request({ email: "dev@y.co", purpose: "signup" }, undefined),
    ).rejects.toMatchObject({
      status: 502,
      code: "OTP_SEND_FAILED",
    });
  });
});

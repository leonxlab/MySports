import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { WorkerApp } from "../../core/worker-app";
import { AppError, unauthorized } from "../../core/errors";
import {
  otpRequestSchema,
  otpVerifySchema,
  type OtpPurpose,
  type OtpRequestInput,
  type OtpVerifyInput,
} from "./schema";

/**
 * OTP email untuk daftar dan login. Kode 6 digit dikirim via Resend HTTP API.
 * Penyimpanan di tabel `auth_otp_codes` (hash saja, tidak pernah teks polos).
 * Rate limit bertingkat supaya tidak bisa dipakai spam:
 *   - kirim: maks 5 permintaan per email per jam, maks 30 per IP per jam
 *   - verifikasi: maks 5 percobaan salah per kode, lalu kode hangus
 *   - cooldown: 60 detik antar pengiriman ke email yang sama
 * Login dengan Google tetap lewat Supabase OAuth; OTP email hanya untuk
 * alur daftar/masuk di dalam aplikasi (in-app), bukan pengganti OAuth.
 */

const CODE_TTL_MINUTES = 5;
const SEND_COOLDOWN_SECONDS = 60;
const MAX_SENDS_PER_EMAIL_PER_HOUR = 5;
const MAX_SENDS_PER_IP_PER_HOUR = 30;
const MAX_VERIFY_ATTEMPTS = 5;
/** Panjang minimum OTP_PEPPER yang dianggap aman untuk production. */
export const MIN_OTP_PEPPER_LENGTH = 32;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function hashEmail(email: string, pepper: string) {
  return sha256(`${email}|${pepper}`);
}

function hashCode(code: string, email: string, pepper: string) {
  return sha256(`${code}|${email}|${pepper}`);
}

function safeEqualHex(a: string, b: string) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export interface AuthOtpService {
  request(input: OtpRequestInput, ip: string | undefined): Promise<{ sent: boolean }>;
  /** Mengembalikan URL pertukaran sesi Supabase (magic link token hash) setelah OTP valid. */
  verify(
    input: OtpVerifyInput,
    ip: string | undefined,
  ): Promise<{ created: boolean; redirect_url: string }>;
}

export function createAuthOtpService(ctx: {
  env: {
    SUPABASE_URL: string;
    SUPABASE_SERVICE_ROLE_KEY: string;
    RESEND_API_KEY: string;
    RESEND_FROM_EMAIL: string;
    OTP_PEPPER: string;
    APP_ENV: "development" | "staging" | "production";
  };
  supabase: import("@supabase/supabase-js").SupabaseClient;
  fetchImpl?: typeof fetch;
}): AuthOtpService {
  const { env, supabase } = ctx;
  const fetchImpl = ctx.fetchImpl ?? fetch;
  let warnedPepperFallback = false;
  let loggedPepperMissing = false;
  let loggedResendMissing = false;

  /**
   * Pepper untuk hash OTP. Di production wajib OTP_PEPPER >= 32 karakter; bila
   * tidak, kirim/verifikasi OTP menjawab 503 (app tetap hidup, fitur lain jalan).
   * Di luar production tetap jatuh ke potongan service-role key supaya dev lokal
   * jalan tanpa konfigurasi tambahan, dengan peringatan sekali.
   */
  function resolvePepper(): string {
    if (env.APP_ENV === "production") {
      if (env.OTP_PEPPER.length < MIN_OTP_PEPPER_LENGTH) {
        if (!loggedPepperMissing) {
          loggedPepperMissing = true;
          console.error(
            `[auth-otp] OTP_PEPPER kosong atau kurang dari ${MIN_OTP_PEPPER_LENGTH} karakter saat APP_ENV=production; OTP dinonaktifkan.`,
          );
        }
        throw new AppError(503, "OTP_NOT_CONFIGURED", "Verifikasi email belum dikonfigurasi");
      }
      return env.OTP_PEPPER;
    }
    if (env.OTP_PEPPER) return env.OTP_PEPPER;
    if (!warnedPepperFallback) {
      warnedPepperFallback = true;
      console.warn(
        "[auth-otp] OTP_PEPPER kosong — memakai potongan SUPABASE_SERVICE_ROLE_KEY (hanya untuk non-production).",
      );
    }
    return env.SUPABASE_SERVICE_ROLE_KEY.slice(0, 32);
  }

  /**
   * Di production email wajib benar-benar terkirim. Tanpa RESEND_API_KEY, mode dev
   * menulis kode OTP ke log; di production itu membocorkan kode ke siapa pun yang
   * bisa membaca log Worker, jadi permintaan kode ditolak 503 sebelum menyentuh DB.
   */
  function assertEmailConfigured() {
    if (env.APP_ENV !== "production" || env.RESEND_API_KEY) return;
    if (!loggedResendMissing) {
      loggedResendMissing = true;
      console.error("[auth-otp] RESEND_API_KEY kosong saat APP_ENV=production; OTP dinonaktifkan.");
    }
    throw new AppError(503, "OTP_NOT_CONFIGURED", "Verifikasi email belum dikonfigurasi");
  }

  function emailOf(raw: string) {
    return raw.trim().toLowerCase();
  }

  async function sendEmail(to: string, code: string, purpose: OtpPurpose) {
    if (!env.RESEND_API_KEY) {
      // Non-production tanpa RESEND_API_KEY: kode ditulis ke log supaya bisa dicoba.
      // Production sudah ditolak lebih dulu oleh assertEmailConfigured().
      console.warn(`[auth-otp] RESEND_API_KEY kosong — kode untuk ${to}: ${code}`);
      return;
    }
    const subject = purpose === "signup" ? "Kode daftar Peluit" : "Kode masuk Peluit";
    try {
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.RESEND_FROM_EMAIL,
          to: [to],
          subject,
          text: `Kode ${purpose === "signup" ? "pendaftaran" : "login"} kamu: ${code}\n\nBerlaku ${CODE_TTL_MINUTES} menit. Jangan bagikan kode ini kepada siapa pun. Kalau bukan kamu yang meminta, abaikan email ini.`,
          html: `<div style="font-family: Arial, sans-serif; max-width: 420px; margin: 0 auto; padding: 24px; border: 1px solid #e5e5e5; border-radius: 8px;">
  <h2 style="margin: 0 0 8px;">Peluit</h2>
  <p style="color: #555;">Gunakan kode ${purpose === "signup" ? "pendaftaran" : "verifikasi"} berikut untuk melanjutkan:</p>
  <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; margin: 24px 0;">${code}</p>
  <p style="color: #555; font-size: 14px;">Kode berlaku selama ${CODE_TTL_MINUTES} menit. Jangan bagikan kode ini kepada siapa pun, termasuk pihak Peluit.</p>
</div>`,
        }),
      });
      if (!response.ok) {
        throw new Error(`Resend API menolak email (HTTP ${response.status})`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new AppError(502, "OTP_SEND_FAILED", `Gagal mengirim email: ${message}`);
    }
  }

  return {
    async request(input, ip) {
      const pepper = resolvePepper();
      assertEmailConfigured();
      const email = emailOf(input.email);
      const now = new Date();
      const hourAgo = new Date(now.getTime() - 3600_000);
      const cooldownAt = new Date(now.getTime() - SEND_COOLDOWN_SECONDS * 1000);

      // cooldown per email
      const { data: last } = await supabase
        .from("auth_otp_codes")
        .select("requested_at")
        .eq("email", email)
        .eq("purpose", input.purpose)
        .gte("requested_at", cooldownAt.toISOString())
        .order("requested_at", { ascending: false })
        .limit(1);
      if (last && last.length > 0) {
        throw new AppError(429, "OTP_COOLDOWN", "Tunggu sebentar sebelum meminta kode lagi");
      }

      // batas per email per jam
      const { count: emailCount } = await supabase
        .from("auth_otp_codes")
        .select("id", { count: "exact", head: true })
        .eq("email", email)
        .eq("purpose", input.purpose)
        .gte("requested_at", hourAgo.toISOString());
      if ((emailCount ?? 0) >= MAX_SENDS_PER_EMAIL_PER_HOUR) {
        throw new AppError(429, "OTP_LIMIT_EMAIL", "Terlalu banyak permintaan kode untuk email ini");
      }

      // batas per IP per jam
      if (ip) {
        const ipHash = sha256(`${ip}|${pepper}`);
        const { count: ipCount } = await supabase
          .from("auth_otp_codes")
          .select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash)
          .gte("requested_at", hourAgo.toISOString());
        if ((ipCount ?? 0) >= MAX_SENDS_PER_IP_PER_HOUR) {
          throw new AppError(429, "OTP_LIMIT_IP", "Terlalu banyak permintaan kode dari jaringan ini");
        }
      }

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const expiresAt = new Date(now.getTime() + CODE_TTL_MINUTES * 60_000);

      // Satu kode aktif per (email, purpose): hanguskan kode lama dengan UPDATE, BUKAN
      // DELETE. Cooldown dan batas per email/IP per jam menghitung baris di tabel ini;
      // kalau baris lama dihapus, siklus "minta kode -> 5 tebakan salah -> minta lagi"
      // tidak pernah kena batas dan tebakan menjadi tak terbatas. consumed_at diisi
      // supaya indeks unik parsial (consumed_at is null) melepas slot untuk kode baru.
      const invalidatedAt = now.toISOString();
      const { error: invalidateError } = await supabase
        .from("auth_otp_codes")
        .update({ consumed_at: invalidatedAt, expires_at: invalidatedAt })
        .eq("email", email)
        .eq("purpose", input.purpose)
        .is("consumed_at", null);
      if (invalidateError) throw new AppError(500, "OTP_STORE_FAILED", "Gagal menyimpan kode");

      const { error } = await supabase.from("auth_otp_codes").insert({
        email,
        email_hash: hashEmail(email, pepper),
        purpose: input.purpose,
        code_hash: hashCode(code, email, pepper),
        expires_at: expiresAt.toISOString(),
        ip_hash: ip ? sha256(`${ip}|${pepper}`) : null,
      });
      if (error) throw new AppError(500, "OTP_STORE_FAILED", "Gagal menyimpan kode");

      await sendEmail(email, code, input.purpose);
      return { sent: true };
    },

    async verify(input, _ip) {
      const pepper = resolvePepper();
      const email = emailOf(input.email);

      const { data: rows, error } = await supabase
        .from("auth_otp_codes")
        .select("id, code_hash, attempts, expires_at, consumed_at")
        .eq("email", email)
        .eq("purpose", input.purpose)
        .is("consumed_at", null)
        .order("requested_at", { ascending: false })
        .limit(1);
      if (error) throw new AppError(500, "OTP_LOOKUP_FAILED", "Gagal memeriksa kode");
      const record = rows?.[0] as { id: string; code_hash: string; attempts: number; expires_at: string } | undefined;
      if (!record) throw unauthorized("Kode tidak ditemukan atau sudah dipakai. Minta kode baru.");

      // Pesan percobaan secara atomik SEBELUM membandingkan hash (audit B1).
      // Request paralel tidak bisa melewati batas: hanya MAX_VERIFY_ATTEMPTS
      // pemesanan yang berhasil per kode, sisanya mendapat null.
      const { data: reserved, error: reserveError } = await supabase.rpc("auth_otp_reserve_attempt", {
        p_code_id: record.id,
        p_max_attempts: MAX_VERIFY_ATTEMPTS,
      });
      if (reserveError) throw new AppError(500, "OTP_LOOKUP_FAILED", "Gagal memeriksa kode");
      const attemptsUsed = typeof reserved === "number" ? reserved : null;
      if (attemptsUsed === null) {
        if (record.expires_at <= new Date().toISOString()) {
          throw unauthorized("Kode sudah kedaluwarsa. Minta kode baru.");
        }
        if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
          throw unauthorized("Terlalu banyak percobaan salah. Minta kode baru.");
        }
        // Batas tercapai oleh request paralel, atau kode baru saja dipakai/diganti.
        throw unauthorized("Kode tidak berlaku lagi. Minta kode baru.");
      }

      if (!safeEqualHex(record.code_hash, hashCode(input.code, email, pepper))) {
        // Kode yang habis percobaannya sengaja TIDAK dihapus: auth_otp_reserve_attempt
        // sudah menolak percobaan berikutnya (attempts = batas), dan barisnya tetap
        // dihitung oleh cooldown serta batas kirim per email/IP per jam.
        throw unauthorized("Kode salah");
      }

      // Tandai terpakai secara atomik: hanya satu request yang berhasil mengubah
      // consumed_at dari null, request lain dengan kode yang sama ditolak.
      const { data: consumed, error: consumeError } = await supabase
        .from("auth_otp_codes")
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", record.id)
        .is("consumed_at", null)
        .select("id");
      if (consumeError) throw new AppError(500, "OTP_LOOKUP_FAILED", "Gagal memeriksa kode");
      if (!consumed || consumed.length === 0) {
        throw unauthorized("Kode tidak ditemukan atau sudah dipakai. Minta kode baru.");
      }

      // Daftar: buat user Supabase (email belum terdaftar).
      // Login: buat magic link supaya frontend dapat sesi tanpa password.
      if (input.purpose === "signup") {
        const { data: created, error: createError } = await supabase.auth.admin.createUser({
          email,
          email_confirm: true,
        });
        if (createError || !created?.user) {
          const message = createError?.message ?? "";
          if (message.includes("already") || message.includes("terdaftar")) {
            throw new AppError(409, "EMAIL_TAKEN", "Email sudah terdaftar, gunakan login");
          }
          throw new AppError(500, "ACCOUNT_CREATE_FAILED", "Gagal membuat akun");
        }
        // TODO(integration): frontend memanggil signInWithOtp untuk sesi setelah akun dibuat.
        return { created: true, redirect_url: `${"/"}?auth=otp-signup` };
      }

      const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      if (linkError || !link?.properties?.hashed_token) {
        throw new AppError(500, "SESSION_FAILED", "Gagal membuat sesi login");
      }
      // Frontend menukar hashed_token ini menjadi sesi lewat
      // supabase.auth.verifyOtp({ type: "magiclink", token_hash, ... }).
      return {
        created: false,
        redirect_url: `/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink`,
      };
    },
  };
}

export const otpServiceSymbol = Symbol("authOtp");

export function registerOtpRoutes(app: WorkerApp) {
  const service = createAuthOtpService(app.ctx);

  app.post("/request", async (request) => {
    const input = otpRequestSchema.parse(request.body);
    const ip =
      (request.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ??
      request.ip;
    return service.request(input, ip);
  });

  app.post("/verify", async (request) => {
    const input = otpVerifySchema.parse(request.body);
    const ip =
      (request.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ??
      request.ip;
    return service.verify(input, ip);
  });
}

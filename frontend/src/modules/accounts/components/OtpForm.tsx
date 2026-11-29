"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { authOtpApi, exchangeSession } from "../auth-otp-api";
import type { OtpPurpose } from "../auth-otp-api";
import { AuthShell } from "./AuthShell";
import styles from "./AuthShell.module.css";

/**
 * Form OTP email dua langkah: minta kode → verifikasi.
 * Dipakai halaman /login (purpose login) dan /register (purpose signup).
 * Login dengan Google tetap tersedia sebagai tombol terpisah.
 */
export function OtpForm({ purpose }: { purpose: OtpPurpose }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const isSignup = purpose === "signup";
  const heading = isSignup ? "Daftar ke Peluit" : "Masuk ke Peluit";

  async function requestCode() {
    setIsLoading(true);
    setErrorMessage("");
    setInfoMessage("");
    try {
      await authOtpApi.request(email, purpose);
      setInfoMessage(`Kode dikirim ke ${email}. Cek folder spam bila tidak ada.`);
      setStep("code");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Gagal meminta kode. Coba lagi.");
    } finally {
      setIsLoading(false);
    }
  }

  async function verifyCode() {
    setIsLoading(true);
    setErrorMessage("");
    try {
      const result = await authOtpApi.verify(email, purpose, code);
      if (isSignup) {
        // Akun dibuat; lanjut ke login OTP agar mendapat sesi.
        setInfoMessage("Akun dibuat. Silakan login dengan kode baru.");
        router.push("/login");
        return;
      }
      // login: tukar token hash magic link menjadi sesi
      const tokenHash = new URLSearchParams(result.redirect_url.split("?")[1] ?? "").get(
        "token_hash",
      );
      if (!tokenHash) {
        setErrorMessage("Gagal membuat sesi. Coba lagi.");
        return;
      }
      await exchangeSession(tokenHash);
      router.push("/");
      router.refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Verifikasi gagal. Coba lagi.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <AuthShell compactMobile>
      <div>
        <h1 className={styles.title} id="otp-title">
          {heading}
        </h1>
        <p className={styles.description}>
          {step === "email"
            ? `Masukkan email kamu${isSignup ? " untuk mendaftar" : " untuk menerima kode masuk"}.`
            : `Kode dikirim ke ${email}. Berlaku 5 menit.`}
        </p>

        {step === "email" ? (
          <form
            className={styles.formStack}
            onSubmit={(event) => {
              event.preventDefault();
              if (!isLoading) void requestCode();
            }}
          >
            <label className={styles.label} htmlFor="otp-email">
              Email
            </label>
            <input
              autoComplete="email"
              disabled={isLoading}
              id="otp-email"
              inputMode="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nama@email.com"
              required
              className={styles.fieldInput}
              type="email"
              value={email}
            />
            <button
              className={styles.primaryButton}
              disabled={isLoading || !email.trim()}
              type="submit"
            >
              {isLoading ? "Mengirim kode..." : "Kirim kode"}
            </button>
          </form>
        ) : (
          <form
            className={styles.formStack}
            onSubmit={(event) => {
              event.preventDefault();
              if (!isLoading) void verifyCode();
            }}
          >
            <label className={styles.label} htmlFor="otp-code">
              Kode 6 digit
            </label>
            <input
              autoFocus
              disabled={isLoading}
              id="otp-code"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              pattern="\d{6}"
              placeholder="••••••"
              required
              className={`${styles.fieldInput} ${styles.codeInput}`}
              type="text"
              value={code}
            />
            <button
              className={styles.primaryButton}
              disabled={isLoading || code.length !== 6}
              type="submit"
            >
              {isLoading ? "Memeriksa..." : isSignup ? "Buat akun" : "Masuk"}
            </button>
            <button
              className={styles.secondaryAction}
              disabled={isLoading}
              onClick={() => {
                setStep("email");
                setCode("");
                setInfoMessage("");
              }}
              type="button"
            >
              Ganti email / minta kode lagi
            </button>
          </form>
        )}

        {infoMessage ? (
          <p aria-live="polite" className={styles.statusMessage}>
            {infoMessage}
          </p>
        ) : null}
        {errorMessage ? (
          <p aria-live="polite" className={styles.errorMessage} role="alert">
            {errorMessage}
          </p>
        ) : null}

        <p className={styles.formFooter}>
          {isSignup ? "Sudah punya akun? " : "Belum punya akun? "}
          <Link className={styles.secondaryAction} href={isSignup ? "/login" : "/register"}>
            {isSignup ? "Masuk" : "Daftar"}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

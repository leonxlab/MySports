"use client";

import { useState } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { env } from "@/lib/env";
import { AuthShell } from "./AuthShell";
import { useMe } from "./SessionProvider";
import styles from "./AuthShell.module.css";

export function LoginPage({ mode = "login" }: { mode?: "login" | "signup" }) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const { user } = useMe();

  if (isLocalDemoMode()) {
    return (
      <main
        style={{
          alignItems: "center",
          background: "#f8fafc",
          display: "flex",
          justifyContent: "center",
          minHeight: "100vh",
          padding: 24,
        }}
      >
        <section
          aria-labelledby="demo-login-title"
          style={{
            background: "#fff",
            border: "1px solid #d7e8f7",
            borderRadius: 20,
            maxWidth: 440,
            padding: 32,
            textAlign: "center",
            width: "100%",
          }}
        >
          <p style={{ color: "#1687c9", fontWeight: 700, margin: "0 0 8px" }}>Mode demo lokal</p>
          <h1 id="demo-login-title" style={{ color: "#102a43", margin: "0 0 8px" }}>
            Preview tanpa login
          </h1>
          <p style={{ color: "#52677d", lineHeight: 1.6 }}>
            Login dilewati hanya untuk preview lokal. Otorisasi backend dan halaman aplikasi lain
            tidak dinonaktifkan.
          </p>
          <Link
            href="/demo/live-scoring"
            style={{
              alignItems: "center",
              background: "#1687c9",
              borderRadius: 12,
              color: "#fff",
              display: "flex",
              fontWeight: 700,
              justifyContent: "center",
              minHeight: 50,
              textDecoration: "none",
            }}
          >
            Buka preview skor langsung
          </Link>
        </section>
      </main>
    );
  }

  async function handleGoogleLogin() {
    setIsLoading(true);
    setErrorMessage("");

    try {
      const { error } = await getSupabase().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: env.siteUrl || window.location.origin,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        setIsLoading(false);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Tidak dapat memulai login dengan Google. Silakan coba lagi.",
      );
      setIsLoading(false);
    }
  }

  if (user) {
    return (
      <AuthShell>
        <div>
          <h1 className={styles.title}>Kamu sudah masuk</h1>
          <p className={styles.description}>
            Masuk sebagai {user.email ?? "akun Peluit"}. Lanjutkan ke beranda untuk mulai main.
          </p>
          <Link className={styles.primaryButton} href="/">
            Ke beranda
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div>
        <h1 className={styles.title} id="login-title">
          {mode === "signup" ? "Daftar ke Peluit" : "Masuk ke Peluit"}
        </h1>
        <p className={styles.description}>
          Gunakan akun Google {mode === "signup" ? "untuk membuat akun atau" : "untuk"} melanjutkan.
        </p>
        <button
          className={styles.googleButton}
          disabled={isLoading}
          onClick={handleGoogleLogin}
          type="button"
        >
          <svg
            aria-hidden="true"
            className={styles.googleIcon}
            height="18"
            viewBox="0 0 48 48"
            width="18"
          >
            <path
              d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"
              fill="#4285F4"
            />
            <path
              d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44Z"
              fill="#34A853"
            />
            <path
              d="M12.6 27.7a12 12 0 0 1 0-7.4v-5.2H5.8a20 20 0 0 0 0 17.8l6.8-5.2Z"
              fill="#FBBC05"
            />
            <path
              d="M24 11.9c3 0 5.7 1 7.8 3.1l5.8-5.8A19.4 19.4 0 0 0 24 4 20 20 0 0 0 5.8 15.1l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4Z"
              fill="#EA4335"
            />
          </svg>
          {isLoading
            ? "Menghubungkan ke Google..."
            : mode === "signup"
              ? "Daftar dengan Google"
              : "Lanjutkan dengan Google"}
        </button>
        <div className={styles.divider}>
          <span>atau</span>
        </div>
        <Link
          className={styles.secondaryButton}
          href={mode === "signup" ? "/register/email" : "/login/email"}
        >
          {mode === "signup" ? "Daftar dengan kode email" : "Masuk dengan kode email"}
        </Link>
        {errorMessage ? (
          <p aria-live="polite" className={styles.errorMessage} role="alert">
            Login gagal: {errorMessage}
          </p>
        ) : null}
        <p className={styles.formFooter}>
          {mode === "signup" ? "Sudah punya akun? " : "Belum punya akun? "}
          <Link
            className={styles.secondaryAction}
            href={mode === "signup" ? "/login" : "/register"}
          >
            {mode === "signup" ? "Masuk" : "Daftar sekarang"}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

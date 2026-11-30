"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { MatchMediaPanel } from "@/modules/devices";
import { ErrorNote, Loading, SPORT_LABEL, useAction } from "@/modules/payments";
import { matchApi } from "../api";
import type { MatchView } from "../types";
import { useLiveMatch } from "../useLiveMatch";
import { CoachScoringPanel } from "./CoachScoringPanel";
import { MatchSettingsForm } from "./MatchSettingsForm";
import styles from "./CoachMatchControl.module.css";

type Control = "start" | "pause" | "resume" | "finish" | "timeout" | "hydration";

const STATUS_LABEL: Record<MatchView["status"], string> = {
  scheduled: "Belum mulai",
  running: "Live",
  paused: "Dijeda",
  finished: "Selesai",
  cancelled: "Dibatalkan",
};

function clock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function CoachMatchControl({ id }: { id: string }) {
  const { match, seconds, error, loading, apply } = useLiveMatch(id);
  const action = useAction();
  const videoPicker = useRef<(() => void) | null>(null);
  const [videoPickerReady, setVideoPickerReady] = useState(false);

  const registerVideoPicker = useCallback((open: (() => void) | null) => {
    videoPicker.current = open;
    setVideoPickerReady(open !== null);
  }, []);

  if (loading)
    return (
      <main className={styles.page} data-app-chrome="true">
        <Loading />
      </main>
    );
  if (!match)
    return (
      <main className={styles.page} data-app-chrome="true">
        <Link className={styles.backLink} href="/open-play">
          ← Kembali ke Open play
        </Link>
        <ErrorNote message={error ?? "Pertandingan tidak ditemukan"} />
      </main>
    );

  async function send(kind: Control) {
    const next = await action.run(() => matchApi[kind](id));
    if (next) apply(next);
  }

  const status = match.status;
  const periods = match.settings.periods;
  const periodSeconds = periods ? periods.durationMinutes * 60 : 0;
  const totalPeriodSeconds = periods ? periodSeconds * periods.count : 0;
  const activePeriod = periods
    ? Math.min(periods.count, Math.floor(seconds / periodSeconds) + 1)
    : 0;
  const periodClock = periods
    ? seconds >= totalPeriodSeconds
      ? 0
      : periodSeconds - (seconds % periodSeconds)
    : seconds;
  const periodLabel = match.sport === "basketball" ? "Kuarter" : "Babak";
  const controls: { kind: Control; label: string; enabled: boolean }[] = [
    { kind: "start", label: "Mulai pertandingan", enabled: status === "scheduled" },
    { kind: "pause", label: "Jeda", enabled: status === "running" },
    { kind: "resume", label: "Lanjutkan", enabled: status === "paused" },
    {
      kind: "timeout",
      label: `Timeout · ${match.timeoutsLeft}`,
      enabled: status === "running" && match.timeoutsLeft > 0,
    },
    {
      kind: "hydration",
      label: `Istirahat minum · ${match.hydrationLeft}`,
      enabled: status === "running" && match.hydrationLeft > 0,
    },
    {
      kind: "finish",
      label: "Akhiri pertandingan",
      enabled: status === "running" || status === "paused",
    },
  ];

  return (
    <main className={styles.page} data-app-chrome="true">
      <header className={styles.topbar}>
        <Link className={styles.brand} href="/open-play" aria-label="Peluit — kembali ke Open play">
          <span className={styles.brandMark}>P</span>
          <span>
            PEL<span>UIT</span>
          </span>
        </Link>
        <div className={styles.topbarRight}>
          <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
            <span aria-hidden="true" /> {STATUS_LABEL[status]}
          </span>
          <button
            type="button"
            className={styles.videoButton}
            disabled={!videoPickerReady}
            title={
              videoPickerReady ? "Pilih video untuk sesi YOLO" : "Hubungkan kamera terlebih dahulu"
            }
            onClick={() => videoPicker.current?.()}
          >
            Pilih video demo
          </button>
        </div>
      </header>

      <div className={styles.pageHeading}>
        <div>
          <Link className={styles.backLink} href="/open-play">
            ← Kembali ke Open play
          </Link>
          <p className={styles.eyebrow}>CONTROLLER PERTANDINGAN</p>
          <h1>{SPORT_LABEL[match.sport]}</h1>
        </div>
        <Link className={styles.settingsLink} href={`/match/${match.id}/settings`}>
          Detail pertandingan
        </Link>
      </div>

      <div className={styles.layout}>
        <div className={styles.primary}>
          <section className={styles.scoreCard} aria-label="Skor dan kontrol pertandingan">
            <div className={styles.scoreHeading}>
              <div>
                <p className={styles.eyebrow}>SKOR LANGSUNG</p>
                <h2>Pertandingan</h2>
              </div>
              <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
                <span aria-hidden="true" /> {STATUS_LABEL[status]}
              </span>
            </div>
            <div className={styles.timer} aria-live="off">
              {clock(periodClock)}
            </div>
            <div className={styles.timerCaption}>
              {periods
                ? `${periodLabel} ${activePeriod}/${periods.count} · ${periods.durationMinutes} menit per periode`
                : `Waktu berjalan · ${match.settings.durationMinutes} menit`}
              {status === "paused" && match.pauseReason ? ` · ${match.pauseReason}` : ""}
            </div>

            <div className={styles.controls}>
              {controls.map(({ kind, label, enabled }) => (
                <button
                  key={kind}
                  type="button"
                  className={
                    kind === "finish"
                      ? styles.finishButton
                      : kind === "start" || kind === "resume"
                        ? styles.primaryButton
                        : styles.controlButton
                  }
                  disabled={!enabled || action.busy}
                  onClick={() => send(kind)}
                >
                  {action.busy ? "Memproses…" : label}
                </button>
              ))}
            </div>
            <p className={styles.breakSummary}>
              Timeout tersedia: {match.timeoutsLeft} · Istirahat minum tersedia:{" "}
              {match.hydrationLeft}
            </p>
            <ErrorNote message={error ?? action.error} />

            <div className={styles.scoreboard}>
              <CoachScoringPanel match={match} />
            </div>
          </section>

          <MatchMediaPanel matchId={match.id} onVideoPickerReady={registerVideoPicker} />
        </div>

        <aside className={styles.sidebar}>
          <section className={styles.infoCard}>
            <p className={styles.eyebrow}>STATUS DETEKSI</p>
            <h2>YOLO GPU worker</h2>
            <p>
              {videoPickerReady
                ? "Kamera tersambung. Pilih video untuk dikirim ke antrean inference."
                : "Hubungkan kamera untuk menyiapkan sumber video dan pairing perangkat."}
            </p>
            <div className={styles.infoRow}>
              <span>Match</span>
              <strong>{STATUS_LABEL[status]}</strong>
            </div>
            <div className={styles.infoRow}>
              <span>Timeout</span>
              <strong>{match.timeoutsLeft} tersisa</strong>
            </div>
            <div className={styles.infoRow}>
              <span>Jeda antar periode</span>
              <strong>{match.settings.breakMinutes} menit</strong>
            </div>
          </section>

          {status === "scheduled" ? (
            <MatchSettingsForm match={match} onSaved={apply} />
          ) : (
            <section className={styles.infoCard}>
              <p className={styles.eyebrow}>PENGATURAN</p>
              <h2>Babak dan timeout</h2>
              <p>
                Pengaturan dikunci setelah pertandingan dimulai. Selesaikan match untuk mengubah
                format berikutnya.
              </p>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

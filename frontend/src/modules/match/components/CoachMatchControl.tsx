"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { MatchMediaPanel } from "@/modules/devices";
import { scoringApi, type Scoreboard, type Team } from "@/modules/scoring";
import { ErrorNote, errorMessage, Loading, SPORT_LABEL, useAction } from "@/modules/payments";
import { matchApi } from "../api";
import type { MatchView } from "../types";
import { MATCH_FORBIDDEN_MESSAGE, useLiveMatch } from "../useLiveMatch";
import { CoachScoringPanel } from "./CoachScoringPanel";
import styles from "./CoachMatchControl.module.css";

type Control = "start" | "pause" | "resume" | "finish" | "timeout" | "hydration";
type PairStatus = {
  code: string | null;
  cameraConnected: boolean;
  width: number | null;
  height: number | null;
  fps: number | null;
  calibrated: boolean;
  consented: boolean;
};
type ScoreHistoryEntry = { team: Team; points: number; time: string };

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
  const { match, seconds, error, loading, apply, forbidden } = useLiveMatch(id);
  const action = useAction();
  const resetAction = useAction();
  const controllerRef = useRef<HTMLElement>(null);
  const lastScoreRef = useRef<{ home: number; away: number } | null>(null);
  const scoreClockRef = useRef("00:00");
  const [pairStatus, setPairStatus] = useState<PairStatus>({
    code: null,
    cameraConnected: false,
    width: null,
    height: null,
    fps: null,
    calibrated: false,
    consented: false,
  });
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [scoreHistory, setScoreHistory] = useState<ScoreHistoryEntry[]>([]);
  const [resetSignal, setResetSignal] = useState(0);
  const [activeTab, setActiveTab] = useState<"controller" | "pair">("controller");
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);

  const handlePairStatus = useCallback((status: PairStatus) => setPairStatus(status), []);
  const handleScoreboard = useCallback(
    (board: Scoreboard) => {
      const current = { home: board.score.home, away: board.score.away };
      const previous = lastScoreRef.current;
      if (previous) {
        const changes: ScoreHistoryEntry[] = [];
        if (current.home > previous.home) {
          changes.push({
            team: "home",
            points: current.home - previous.home,
            time: scoreClockRef.current,
          });
        }
        if (current.away > previous.away) {
          changes.push({
            team: "away",
            points: current.away - previous.away,
            time: scoreClockRef.current,
          });
        }
        if (changes.length) {
          setScoreHistory((history) => [...changes.reverse(), ...history].slice(0, 30));
        }
      }
      lastScoreRef.current = current;
      setScoreboard(board);
    },
    [],
  );

  if (forbidden)
    return (
      <main className={styles.page} data-app-chrome="true">
        <ErrorNote message={MATCH_FORBIDDEN_MESSAGE} />
      </main>
    );
  if (loading)
    return (
      <main className={styles.page} data-app-chrome="true">
        <Loading />
      </main>
    );
  if (!match)
    return (
      <main className={styles.page} data-app-chrome="true">
        <ErrorNote message={error ?? "Pertandingan tidak ditemukan"} />
      </main>
    );

  async function send(kind: Control) {
    const next = await action.run(() => matchApi[kind](id));
    if (next) apply(next);
  }

  async function resetScore() {
    if (
      !window.confirm(
        "Reset skor pertandingan? Semua kejadian skor aktif akan dibatalkan, tetapi jejak audit tetap tersimpan.",
      )
    ) {
      return;
    }
    const board = await resetAction.run(() => scoringApi.resetScoreboard(id));
    if (board) {
      lastScoreRef.current = { home: 0, away: 0 };
      setScoreboard(board);
      setScoreHistory([]);
      setResetSignal((signal) => signal + 1);
    }
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await controllerRef.current?.requestFullscreen();
      setFullscreenError(null);
    } catch (e) {
      setFullscreenError(errorMessage(e));
    }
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
  const currentClock = clock(periodClock);
  scoreClockRef.current = currentClock;
  const periodLabel = match.sport === "basketball" ? "Kuarter" : "Babak";
  const primaryControl: Control | null =
    status === "scheduled" ? "start" : status === "running" ? "pause" : status === "paused" ? "resume" : null;
  const primaryLabel =
    primaryControl === "start"
      ? "Mulai pertandingan"
      : primaryControl === "pause"
        ? "Jeda pertandingan"
        : primaryControl === "resume"
          ? "Lanjutkan pertandingan"
          : STATUS_LABEL[status];
  const extraControls: { kind: Control; label: string; enabled: boolean }[] = [
    { kind: "timeout", label: `Timeout · ${match.timeoutsLeft} tersisa`, enabled: match.timeoutsLeft > 0 },
    {
      kind: "hydration",
      label: `Istirahat minum · ${match.hydrationLeft} tersisa`,
      enabled: match.hydrationLeft > 0,
    },
    { kind: "finish", label: "Akhiri pertandingan", enabled: true },
  ];

  return (
    <main ref={controllerRef} className={styles.page} data-app-chrome="true">
      <header className={styles.topbar}>
        <Link className={styles.brand} href="/open-play" aria-label="Peluit — kembali ke Open play">
          <Image src="/brand/peluit-mark.png" alt="" width={24} height={26} priority />
          <strong>ELUIT</strong>
        </Link>
        <strong className={styles.liveLabel}>Skor langsung</strong>
        <span className={styles.sportBadge}>{SPORT_LABEL[match.sport]}</span>
        <nav className={styles.tabs} aria-label="Controller pertandingan">
          <button
            type="button"
            className={activeTab === "controller" ? styles.activeTab : undefined}
            onClick={() => {
              setActiveTab("controller");
              document.getElementById("match-controller")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            Controller
          </button>
          <button
            type="button"
            className={activeTab === "pair" ? styles.activeTab : undefined}
            onClick={() => {
              setActiveTab("pair");
              document.getElementById("match-pair")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            Pair Device
          </button>
        </nav>
        <span className={styles.pinSummary}>PIN sesi {pairStatus.code ?? "—"}</span>
        <span className={styles.headerSpacer} />
        <span className={styles.workerStatus}>
          <i className={pairStatus.cameraConnected ? styles.onlineDot : styles.waitingDot} />
          {pairStatus.cameraConnected ? "Kamera tersambung" : "Menunggu kamera"}
        </span>
        <Link className={styles.topButton} href={`/match/${match.id}/settings`}>
          Pengaturan
        </Link>
        <button
          className={styles.topButton}
          type="button"
          // Backend menolak reset setelah match finished/cancelled (409 MATCH_CLOSED).
          disabled={resetAction.busy || status === "finished" || status === "cancelled"}
          onClick={resetScore}
        >
          {resetAction.busy ? "Mereset…" : "Reset sesi"}
        </button>
        <button className={styles.topButton} type="button" onClick={toggleFullscreen}>
          Layar penuh
        </button>
      </header>

      <div id="match-controller" className={styles.dashboard}>
        <section className={styles.matchCard} aria-label="Kontrol skor">
          <div className={styles.matchInfo}>
            <label className={styles.sportSelector}>
              <span>CABANG OLAHRAGA</span>
              <select aria-label="Cabang olahraga" value={match.sport} disabled>
                <option value={match.sport}>{SPORT_LABEL[match.sport]}</option>
              </select>
            </label>
            <h1>Controller pertandingan</h1>
            <div className={styles.matchActions}>
              <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
                <i /> {STATUS_LABEL[status]}
              </span>
              <button
                type="button"
                className={styles.pauseButton}
                disabled={!primaryControl || action.busy}
                onClick={() => primaryControl && send(primaryControl)}
              >
                {action.busy ? "Memproses…" : primaryLabel}
              </button>
            </div>
          </div>
          <CoachScoringPanel
            match={match}
            clock={currentClock}
            resetSignal={resetSignal}
            onBoardChange={handleScoreboard}
          />
          <div className={styles.aiCard}>
            <i className={pairStatus.cameraConnected ? styles.onlineDot : styles.waitingDot} />
            <strong>
              {pairStatus.cameraConnected ? "Kamera terhubung" : "Menunggu kamera"}
            </strong>
            <span className={styles.fps}>
              {pairStatus.fps ? `${Math.round(pairStatus.fps)} FPS` : "— FPS"}
            </span>
            <span className={styles.cameraDimensions}>
              {pairStatus.width && pairStatus.height
                ? `${pairStatus.width} × ${pairStatus.height}`
                : "Resolusi belum tersedia"}
            </span>
            <span className={styles.aiState}>
              {pairStatus.calibrated
                ? "Lapangan terkalibrasi"
                : pairStatus.consented
                  ? "Kalibrasi lapangan diperlukan"
                  : "Menunggu persetujuan pemain"}
            </span>
          </div>
          {periods && (
            <p className={styles.periodCaption}>
              {periodLabel} {activePeriod}/{periods.count} · {periods.durationMinutes} menit per
              periode
            </p>
          )}
          {status === "paused" && match.pauseReason && (
            <p className={styles.pauseReason}>Jeda: {match.pauseReason}</p>
          )}
          <ErrorNote message={error ?? action.error ?? resetAction.error} />
          <details className={styles.extraControls}>
            <summary>Kontrol pertandingan lainnya</summary>
            <div>
              {extraControls.map(({ kind, label, enabled }) => (
                <button
                  key={kind}
                  type="button"
                  disabled={
                    !enabled ||
                    action.busy ||
                    (kind !== "finish" && status !== "running") ||
                    (kind === "finish" && status !== "running" && status !== "paused")
                  }
                  onClick={() => send(kind)}
                >
                  {label}
                </button>
              ))}
            </div>
          </details>
        </section>

        <MatchMediaPanel
          matchId={match.id}
          sport={match.sport}
          clock={currentClock}
          running={status === "running"}
          score={{
            home: scoreboard?.score.home ?? 0,
            away: scoreboard?.score.away ?? 0,
          }}
          onStatusChange={handlePairStatus}
        />

        <aside className={styles.sidePanel}>
          <section className={styles.infoCard}>
            <div className={styles.sideHeading}>
              <h2>Status YOLO</h2>
              <span>{SPORT_LABEL[match.sport]}</span>
            </div>
            <div className={styles.infoRow}>
              <span>YOLO</span>
              <strong>Pemrosesan per segmen</strong>
            </div>
            <div className={styles.infoRow}>
              <span>Resolusi</span>
              <strong>
                {pairStatus.width && pairStatus.height
                  ? `${pairStatus.width} × ${pairStatus.height}`
                  : "—"}
              </strong>
            </div>
            <div className={styles.infoRow}>
              <span>FPS kamera</span>
              <strong>{pairStatus.fps ? Math.round(pairStatus.fps) : "—"}</strong>
            </div>
            <div className={styles.infoRow}>
              <span>Kalibrasi</span>
              <strong>{pairStatus.calibrated ? "Siap" : "Belum"}</strong>
            </div>
            <div className={styles.infoRow}>
              <span>Worker GPU</span>
              <strong>Supabase → GPU lokal</strong>
            </div>
          </section>

          <section className={styles.infoCard}>
            <div className={styles.sideHeading}>
              <h2>Riwayat skor</h2>
              <strong>{scoreHistory.length}</strong>
            </div>
            {scoreHistory.length === 0 ? (
              <p>Belum ada skor.</p>
            ) : (
              <ul className={styles.historyList}>
                {scoreHistory.map((entry, index) => (
                  <li key={`${entry.time}-${index}`}>
                    <span>
                      {entry.team === "home" ? "Tuan rumah" : "Tamu"} +{entry.points}
                    </span>
                    <span>{entry.time}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/match/${match.id}/result`}>Lihat hasil dan statistik</Link>
          </section>

          {fullscreenError && <ErrorNote message={fullscreenError} />}
        </aside>
      </div>
    </main>
  );
}

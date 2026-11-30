"use client";

import { useEffect, useState } from "react";
import { ErrorNote, errorMessage, useAction } from "@/modules/payments";
import type { Sport } from "@/modules/venues";
import { devicesApi } from "../api";
import type { DeviceRole, SessionView } from "../types";
import { useSessionLive } from "../useSessionLive";
import { CameraScreen } from "./CameraScreen";
import styles from "./MatchMediaPanel.module.css";

const ROLE_LABEL: Record<DeviceRole, string> = {
  camera_home: "Kamera utama",
  camera_away: "Kamera kedua",
  controller: "Controller",
};

interface PairStatus {
  code: string | null;
  cameraConnected: boolean;
  width: number | null;
  height: number | null;
  fps: number | null;
  calibrated: boolean;
  consented: boolean;
}

export function MatchMediaPanel({
  matchId,
  sport,
  clock,
  running,
  score,
  onStatusChange,
}: {
  matchId: string;
  sport: Sport;
  clock: string;
  running: boolean;
  score: { home: number; away: number };
  onStatusChange?: (status: PairStatus) => void;
}) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [localCamera, setLocalCamera] = useState(false);
  const [origin, setOrigin] = useState("");
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { session, error: sessionError, setSession } = useSessionLive(sessionId);
  const createAction = useAction();
  const joinAction = useAction();

  useEffect(() => setOrigin(window.location.origin), []);

  const cameraDevice = session?.devices.find((device) => device.role === "camera_home");
  const cameraConnected = cameraDevice?.online ?? false;

  useEffect(() => {
    onStatusChange?.({
      code: session?.code ?? null,
      cameraConnected,
      width: cameraDevice?.capability?.width ?? null,
      height: cameraDevice?.capability?.height ?? null,
      fps: cameraDevice?.capability?.fps ?? null,
      calibrated: session?.calibratedCameras.includes("home") ?? false,
      consented: Boolean(session?.consentAt),
    });
  }, [
    cameraConnected,
    cameraDevice?.capability?.fps,
    cameraDevice?.capability?.height,
    cameraDevice?.capability?.width,
    onStatusChange,
    session?.calibratedCameras,
    session?.code,
    session?.consentAt,
  ]);

  async function createSession() {
    const created = await createAction.run(() => devicesApi.createSession({ matchId, sport }));
    if (created) {
      setSessionId(created.id);
      setSession(created);
      setLocalCamera(false);
    }
  }

  async function connectLocalCamera() {
    if (!session?.code) return;
    const joined = await joinAction.run(() => devicesApi.joinSession(session.code!, "camera_home"));
    if (joined) {
      setSession(joined.session);
      setLocalCamera(true);
    }
  }

  async function copyPairingLink() {
    if (!session?.code || !origin) return;
    try {
      await navigator.clipboard.writeText(
        `${origin}/device/pair?code=${encodeURIComponent(session.code)}`,
      );
      setCopied(true);
      setCopyError(null);
    } catch (error) {
      setCopied(false);
      setCopyError(errorMessage(error));
    }
  }

  const pairingLink =
    session?.code && origin
      ? `${origin}/device/pair?code=${encodeURIComponent(session.code)}`
      : null;

  return (
    <>
      <section id="match-camera" className={styles.cameraPanel} aria-label="Kamera pertandingan">
        <div className={styles.cameraContent}>
          {localCamera && session ? (
            <CameraScreen
              sessionId={session.id}
              camera="home"
              overlay={{ clock, running, score }}
            />
          ) : (
            <div className={styles.cameraStage}>
              <div className={styles.cameraPlaceholder}>
                <span className={styles.cameraIcon} aria-hidden="true">
                  ◉
                </span>
                <strong>
                  {cameraConnected
                    ? "Kamera terhubung dari perangkat lain"
                    : "Kamera pertandingan belum terhubung"}
                </strong>
                <p>
                  {cameraConnected
                    ? "Pratinjau video tampil di perangkat kamera. Klip diproses worker GPU setelah dikirim."
                    : "Buat PIN pairing, lalu izinkan kamera belakang atau unggah video pertandingan."}
                </p>
                {!sessionId ? (
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={createAction.busy}
                    onClick={createSession}
                  >
                    {createAction.busy ? "Menyiapkan sesi…" : "Buat sesi kamera"}
                  </button>
                ) : !cameraConnected ? (
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={joinAction.busy || !session?.code}
                    onClick={connectLocalCamera}
                  >
                    {joinAction.busy ? "Menghubungkan…" : "Izinkan kamera"}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
        <div className={styles.cameraCaption}>
          <span>
            <i className={cameraConnected ? styles.connectedDot : styles.waitingDot} />
            {cameraConnected ? "Kamera tersambung" : "Menunggu kamera"}
          </span>
          <span>Deteksi YOLO diproses melalui antrean video</span>
        </div>
        <ErrorNote message={createAction.error ?? joinAction.error ?? sessionError} />
      </section>

      <aside id="match-pair" className={styles.pairPanel} aria-labelledby="pair-title">
        <div className={styles.pairHeading}>
          <h2 id="pair-title">Pair Device</h2>
          <span>{cameraConnected ? "Terhubung" : "Menunggu"}</span>
        </div>
        {session?.code ? (
          <>
            <div className={styles.pinCard}>
              <span>PIN Controller</span>
              <strong>{session.code}</strong>
              <button type="button" onClick={copyPairingLink}>
                {copied ? "Tersalin" : "Salin PIN"}
              </button>
              <p>Di HP buka halaman pairing, lalu masukkan PIN ini.</p>
              {pairingLink && <code>{pairingLink}</code>}
            </div>
            <div className={styles.devices} aria-label="Status perangkat">
              {(["camera_home", "camera_away", "controller"] as const).map((role) => {
                const device = session.devices.find((entry) => entry.role === role);
                return (
                  <div className={styles.device} key={role}>
                    <span>{ROLE_LABEL[role]}</span>
                    <strong className={device?.online ? styles.online : styles.offline}>
                      {device?.online ? "Online" : "Menunggu"}
                    </strong>
                  </div>
                );
              })}
            </div>
            <span className={styles.expires}>
              PIN berlaku sampai {new Date(session.expiresAt).toLocaleTimeString()}
            </span>
          </>
        ) : session ? (
          <p className={styles.notice}>PIN hanya tersedia bagi coach pemilik sesi.</p>
        ) : (
          <div className={styles.pairEmpty}>
            <p>Buat sesi untuk menghubungkan kamera HP atau perangkat kedua.</p>
            <button type="button" disabled={createAction.busy} onClick={createSession}>
              {createAction.busy ? "Menyiapkan sesi…" : "Buat PIN pairing"}
            </button>
          </div>
        )}
        <ErrorNote message={copyError} />
      </aside>
    </>
  );
}

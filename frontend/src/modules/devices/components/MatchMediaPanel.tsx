"use client";

import { useEffect, useState } from "react";
import { ErrorNote, errorMessage, useAction } from "@/modules/payments";
import { devicesApi } from "../api";
import type { DeviceRole } from "../types";
import { useSessionLive } from "../useSessionLive";
import { CameraScreen } from "./CameraScreen";
import styles from "./MatchMediaPanel.module.css";

const ROLE_LABEL: Record<DeviceRole, string> = {
  camera_home: "Kamera utama",
  camera_away: "Kamera kedua",
  controller: "Controller",
};

export function MatchMediaPanel({
  matchId,
  onVideoPickerReady,
}: {
  matchId: string;
  onVideoPickerReady?: (open: (() => void) | null) => void;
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

  async function createSession() {
    const created = await createAction.run(() => devicesApi.createSession({ matchId }));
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

  const cameraHomeConnected =
    session?.devices.some((device) => device.role === "camera_home") ?? false;
  const pairingLink =
    session?.code && origin
      ? `${origin}/device/pair?code=${encodeURIComponent(session.code)}`
      : null;

  return (
    <section className={styles.panel} aria-labelledby="match-media-title">
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>SUMBER VIDEO</p>
          <h2 id="match-media-title">Kamera dan deteksi YOLO</h2>
        </div>
        <span className={styles.liveBadge}>
          <span aria-hidden="true" /> Supabase → YOLO GPU
        </span>
      </header>

      <p className={styles.description}>
        Gunakan kamera belakang perangkat atau pilih video. Klip dikirim lewat Supabase Storage
        untuk diambil worker YOLO GPU; hasil tidak diproses lewat websocket demo.
      </p>

      {!sessionId ? (
        <button type="button" onClick={createSession} disabled={createAction.busy}>
          {createAction.busy ? "Membuat sesi…" : "Buat sesi kamera"}
        </button>
      ) : session ? (
        <>
          {session.code ? (
            <div className={styles.pairCard}>
              <div>
                <span className={styles.muted}>KODE PAIRING</span>
                <strong className={styles.pairCode}>{session.code}</strong>
                <span className={styles.muted}>
                  Berlaku sampai {new Date(session.expiresAt).toLocaleTimeString()}
                </span>
              </div>
              <button type="button" className={styles.copyButton} onClick={copyPairingLink}>
                {copied ? "Tersalin" : "Salin tautan"}
              </button>
            </div>
          ) : (
            <p className={styles.notice}>Kode pairing hanya tersedia bagi coach pemilik sesi.</p>
          )}

          <div className={styles.devices} aria-label="Status perangkat">
            {(["camera_home", "camera_away", "controller"] as const).map((role) => {
              const device = session.devices.find((entry) => entry.role === role);
              return (
                <div className={styles.device} key={role}>
                  <span>{ROLE_LABEL[role]}</span>
                  <span className={device?.online ? styles.online : styles.offline}>
                    {device?.online ? "Terhubung" : "Menunggu"}
                  </span>
                </div>
              );
            })}
          </div>

          {localCamera ? (
            <div className={styles.camera}>
              <CameraScreen
                sessionId={session.id}
                camera="home"
                onVideoPickerReady={onVideoPickerReady}
              />
            </div>
          ) : cameraHomeConnected ? (
            <p className={styles.notice}>
              Kamera utama terhubung dari perangkat lain. Buka tautan pairing di ponsel untuk
              melihat pratinjau dan mengirim video.
            </p>
          ) : (
            <button
              type="button"
              onClick={connectLocalCamera}
              disabled={joinAction.busy || !session.code}
            >
              {joinAction.busy ? "Menghubungkan…" : "Gunakan kamera di perangkat ini"}
            </button>
          )}
          {pairingLink && (
            <p className={styles.pairingLink}>
              Tautan perangkat: <a href={pairingLink}>{pairingLink}</a>
            </p>
          )}
        </>
      ) : (
        <p className={styles.notice}>Memuat sesi pairing…</p>
      )}

      <ErrorNote message={createAction.error ?? joinAction.error ?? sessionError ?? copyError} />
    </section>
  );
}

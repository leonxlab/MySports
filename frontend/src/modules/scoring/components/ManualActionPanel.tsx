"use client";

import { useRef, useState } from "react";
import { ErrorNote, useAction } from "@/modules/payments";
import type { Sport } from "@/modules/venues";
import { createActionIds, manualActionKey, replayNotice } from "../actionIds";
import { scoringApi } from "../api";
import type { AddEventBody, Scoreboard, Team } from "../types";
import styles from "./ManualActionPanel.module.css";

/**
 * Label aksi yang tidak bisa dideteksi AI (jenis tembakan, tendangan, pukulan). Hanya label untuk
 * statistik; poin dan validasinya dihitung backend. TODO(decision): daftar final per cabang.
 */
const ACTIONS: Record<Sport, string[]> = {
  basketball: ["layup", "jump shot", "dunk", "free throw"],
  futsal: ["tendangan kaki kanan", "tendangan kaki kiri", "sundulan", "penalti"],
  badminton: ["smash", "lob", "drop shot", "drive", "netting"],
  tennis: ["ace", "forehand", "backhand", "volley", "smash"],
  padel: ["bandeja", "vibora", "volley", "smash", "lob"],
};

interface Props {
  matchId: string;
  sport: Sport;
  team: Team;
  scorerId: string | null;
  onScored: (board: Scoreboard) => void;
  compact?: boolean;
}

/**
 * Input skor manual Coach. Selalu tersedia, termasuk saat kamera terputus.
 * Tiap aksi membawa `clientEventId` (actionIds.ts): mengulang aksi yang sama setelah galat jaringan
 * atau tap ganda tidak menambah poin dua kali. Bila backend menjawab replay, Coach diberi tahu bahwa
 * tap itu tidak menambah poin (replayNotice), supaya poin baru dengan isi sama tidak hilang diam-diam.
 */
export function ManualActionPanel({
  matchId,
  sport,
  team,
  scorerId,
  onScored,
  compact = false,
}: Props) {
  const [action, setAction] = useState("");
  const run = useAction();
  const actionIds = useRef(createActionIds());
  /** Pemberitahuan replay (B4): tap terakhir tidak menambah poin karena aksinya sudah tercatat. */
  const [notice, setNotice] = useState<string | null>(null);

  async function send(body: Omit<AddEventBody, "team" | "scorerId" | "action" | "clientEventId">) {
    const full: AddEventBody = {
      ...body,
      team,
      ...(scorerId ? { scorerId } : {}),
      ...(action ? { action } : {}),
    };
    const key = manualActionKey(full);
    const clientEventId = actionIds.current.idFor(key);
    setNotice(null);
    const board = await run.run(() => scoringApi.addScoreEvent(matchId, { ...full, clientEventId }));
    if (board) {
      // Replay juga di-settle: tap berikutnya dengan isi sama adalah poin baru (id baru).
      actionIds.current.settle(key);
      setNotice(replayNotice(board));
      onScored(board);
      setAction("");
    }
  }

  const teamLabel = team === "home" ? "Tuan rumah" : "Tamu";
  return (
    <fieldset className={compact ? styles.compact : undefined} disabled={run.busy}>
      <legend className={compact ? styles.visuallyHidden : undefined}>
        Input skor ({teamLabel})
      </legend>
      {!compact && (
        <label>
          Jenis aksi{" "}
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Tidak dicatat</option>
            {ACTIONS[sport].map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={compact ? styles.compactButtons : styles.buttons}>
        {sport === "basketball" &&
          ([1, 2, 3] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-label={`Tambah ${p} poin untuk ${teamLabel}`}
              onClick={() => send({ kind: "basket_made", points: p })}
            >
              +{p}{compact ? "" : " poin"}
            </button>
          ))}
        {sport === "futsal" && (
          <button type="button" onClick={() => send({ kind: "goal" })}>
            Gol
          </button>
        )}
        {(sport === "badminton" || sport === "tennis" || sport === "padel") && (
          <button type="button" onClick={() => send({ kind: "point" })}>
            Poin rally
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {run.error && <ErrorNote message={run.error} />}
    </fieldset>
  );
}

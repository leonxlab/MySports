"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { bracketApi } from "@/modules/bracket/api";
import { ErrorNote, Loading, useLoad } from "@/modules/payments";
import {
  FoulPanel,
  ManualActionPanel,
  ScoreboardView,
  ScorerPicker,
  SuggestionQueue,
  SCOREBOARD_FORBIDDEN_MESSAGE,
  useScoreboard,
  type Scoreboard,
  type Team,
} from "@/modules/scoring";
import type { MatchView } from "../types";
import styles from "./CoachScoringPanel.module.css";

/** Bagian skor live di controller Coach. Seluruh aksi tetap dihitung backend scoring. */
export function CoachScoringPanel({
  match,
  clock,
  resetSignal,
  onBoardChange,
}: {
  match: MatchView;
  clock: string;
  resetSignal?: number;
  onBoardChange?: (board: Scoreboard) => void;
}) {
  const { board, error, loading, apply, refresh, forbidden } = useScoreboard(match.id);
  const players = useLoad(
    async () =>
      match.bracketMatchId
        ? bracketApi.getMatchPlayers(match.bracketMatchId)
        : { home: [], away: [] },
    [match.bracketMatchId],
  );
  const [team, setTeam] = useState<Team>("home");
  const [scorerId, setScorerId] = useState<string | null>(null);
  const [foulNote, setFoulNote] = useState<string | null>(null);

  useEffect(() => {
    if (board) onBoardChange?.(board);
  }, [board, onBoardChange]);

  useEffect(() => {
    if (resetSignal) void refresh();
  }, [refresh, resetSignal]);

  if (forbidden) return <ErrorNote message={SCOREBOARD_FORBIDDEN_MESSAGE} />;
  if (loading) return <Loading />;
  if (!board) return <ErrorNote message={error ?? "Papan skor tidak tersedia"} />;

  const home = players.data?.home ?? [];
  const away = players.data?.away ?? [];
  const open = match.status !== "finished" && match.status !== "cancelled" && !board.finished;

  function changeTeam(next: Team) {
    setTeam(next);
    setScorerId(null);
  }

  return (
    <div className={styles.root} data-controller-score>
      <ErrorNote message={error} />
      <div className={styles.scoreLine} aria-label="Skor langsung">
        <div className={styles.team}>
          <label className={team === "home" ? styles.selectedTeam : undefined}>
            <input
              type="radio"
              name={`scoring-team-${match.id}`}
              checked={team === "home"}
              onChange={() => changeTeam("home")}
            />
            <span>Tuan rumah</span>
          </label>
          <strong aria-label="Skor tuan rumah">{board.score.home}</strong>
          {open && (
            <ManualActionPanel
              compact
              matchId={match.id}
              sport={match.sport}
              team="home"
              scorerId={team === "home" ? scorerId : null}
              onScored={apply}
            />
          )}
        </div>
        <div className={styles.clock} aria-label="Waktu pertandingan">
          <strong aria-hidden="true">:</strong>
          <time>{clock}</time>
        </div>
        <div className={styles.team}>
          <label className={team === "away" ? styles.selectedTeam : undefined}>
            <input
              type="radio"
              name={`scoring-team-${match.id}`}
              checked={team === "away"}
              onChange={() => changeTeam("away")}
            />
            <span>Tamu</span>
          </label>
          <strong aria-label="Skor tamu">{board.score.away}</strong>
          {open && (
            <ManualActionPanel
              compact
              matchId={match.id}
              sport={match.sport}
              team="away"
              scorerId={team === "away" ? scorerId : null}
              onScored={apply}
            />
          )}
        </div>
      </div>
      {board.finished && <p className={styles.finished}>Pertandingan selesai</p>}
      <details className={styles.advanced}>
        <summary>Riwayat dan kontrol skor</summary>
        <ScoreboardView board={board} />
        {players.error && <ErrorNote message={players.error} />}
        {open && (
          <>
            <ScorerPicker
              attacking={team}
              home={home}
              away={away}
              value={scorerId}
              onChange={setScorerId}
              onAttackingChange={changeTeam}
            />
            {home.length + away.length > 0 && (
              <FoulPanel
                matchId={match.id}
                players={[...home, ...away]}
                onAdded={() => setFoulNote("Pelanggaran tercatat.")}
              />
            )}
            {foulNote && <p role="status">{foulNote}</p>}
            <SuggestionQueue suggestions={board.suggestions} onChange={apply} />
          </>
        )}
        <Link href={`/match/${match.id}/result`}>Lihat hasil dan statistik</Link>
      </details>
    </div>
  );
}

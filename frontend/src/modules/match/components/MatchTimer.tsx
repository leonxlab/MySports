"use client";

import { ErrorNote, formatDuration, Loading, SPORT_LABEL } from "@/modules/payments";
import { FocusShell, focusStyles } from "@/components/feed";
import type { MatchStatus } from "../types";
import { MATCH_FORBIDDEN_MESSAGE, useLiveMatch } from "../useLiveMatch";

const STATUS_LABEL: Record<MatchStatus, string> = {
  scheduled: "Belum mulai",
  running: "Berjalan",
  paused: "Dijeda",
  finished: "Selesai",
  cancelled: "Dibatalkan",
};
const PAUSE_LABEL = {
  manual: "Jeda",
  timeout: "Jeda taktis",
  hydration: "Istirahat minum",
} as const;

/** Tampilan timer langsung untuk semua pengguna (hanya baca). */
export function MatchTimer({ id }: { id: string }) {
  const { match, seconds, error, loading, forbidden } = useLiveMatch(id);
  if (forbidden)
    return (
      <FocusShell title="Pertandingan" exitHref="/open-play" status="Tidak ada akses">
        <ErrorNote message={MATCH_FORBIDDEN_MESSAGE} />
      </FocusShell>
    );
  if (loading)
    return (
      <FocusShell title="Pertandingan" exitHref="/open-play" status="Memuat">
        <Loading />
      </FocusShell>
    );
  if (!match)
    return (
      <FocusShell title="Pertandingan" exitHref="/open-play" status="Tidak tersedia">
        <ErrorNote message={error} />
      </FocusShell>
    );
  const status = match.status === "running" ? "Live" : STATUS_LABEL[match.status];
  return (
    <FocusShell title="Pertandingan" exitHref="/open-play" status={status}>
      <ErrorNote message={error} />
      <MatchPanel match={match} seconds={seconds} />
    </FocusShell>
  );
}

export function MatchPanel({
  match,
  seconds,
}: {
  match: NonNullable<ReturnType<typeof useLiveMatch>["match"]>;
  seconds: number;
}) {
  const total = match.settings.durationMinutes * 60;
  const period = match.settings.periods;
  const periodSeconds = period ? period.durationMinutes * 60 : 0;
  const activePeriod = period ? Math.min(period.count, Math.floor(seconds / periodSeconds) + 1) : 0;
  const periodRemaining = period
    ? seconds >= period.count * periodSeconds
      ? 0
      : periodSeconds - (seconds % periodSeconds)
    : 0;
  const periodLabel = match.sport === "basketball" ? "Kuarter" : "Babak";
  return (
    <section className={focusStyles.matchCard}>
      <div className={focusStyles.muted}>
        {SPORT_LABEL[match.sport]} · {STATUS_LABEL[match.status]}
        {match.status === "paused" && match.pauseReason
          ? ` (${PAUSE_LABEL[match.pauseReason]})`
          : ""}
      </div>
      <div className={focusStyles.matchClock} aria-live="off">
        {period ? formatDuration(periodRemaining) : formatDuration(seconds)}
      </div>
      {period && (
        <div className={focusStyles.muted}>
          {periodLabel} {activePeriod}/{period.count} · {period.durationMinutes} menit per periode
        </div>
      )}
      <div className={focusStyles.muted}>
        Durasi pertandingan {match.settings.durationMinutes} menit
        {seconds > total && match.status !== "finished" ? " · melewati waktu" : ""}
      </div>
      <div>
        Jeda taktis tersisa {match.timeoutsLeft} · Istirahat minum tersisa {match.hydrationLeft}
      </div>
    </section>
  );
}

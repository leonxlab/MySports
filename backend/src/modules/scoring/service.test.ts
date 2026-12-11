import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../core/context";
import { AppError } from "../../core/errors";
import type { AuthUser } from "../../core/roles";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { addEventBody } from "./schema";
import {
  createScoringService,
  SCORE_MUTATION_ATTEMPTS,
  teamFromSuggestion,
  type SuggestedEvent,
} from "./service";

const coach: AuthUser = { id: "coach", roles: ["user", "coach"] };
const otherCoach: AuthUser = { id: "other", roles: ["user", "coach"] };

const MATCH = "11111111-1111-4111-8111-111111111111";
const CLIENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CLIENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
type RpcResult = { data: unknown; error: unknown };

/**
 * Tiruan fungsi SQL di supabase/migrations/20261205090300_scoring_idempotency_and_version.sql
 * (scoring_bump_version, scoring_add_event, scoring_update_event, scoring_reset_events,
 * scoring_add_foul, scoring_set_player_points) di atas
 * tabel fakeSupabase. `beforeRpc` dipanggil sebelum fungsi dijalankan untuk meniru perangkat lain
 * yang menulis di antara validasi backend dan panggilan RPC.
 */
function scoringSql(tables: () => Tables, hooks: { beforeRpc?: (name: string) => void }) {
  const lockOpen = (matchId: unknown) => {
    const m = tables().matches!.find((r) => r.id === matchId);
    if (!m) return "not_found";
    if (m.status === "finished" || m.status === "cancelled") return "closed";
    return "open";
  };
  const bump = (matchId: unknown, expected: unknown) => {
    const open = lockOpen(matchId);
    if (open !== "open") return { status: open };
    const versions = (tables().score_versions ??= []);
    let v = versions.find((r) => r.match_id === matchId);
    if (!v) versions.push((v = { match_id: matchId, version: 0 }));
    if (v.version !== expected) return { status: "conflict" };
    v.version = (v.version as number) + 1;
    return { status: "ok", version: v.version };
  };
  const unbump = (matchId: unknown) => {
    const v = tables().score_versions!.find((r) => r.match_id === matchId)!;
    v.version = (v.version as number) - 1;
  };
  return {
    scoring_add_event: (a: Row) => {
      hooks.beforeRpc?.("scoring_add_event");
      const events = tables().score_events!;
      const dup = (r: Row) => a.p_client_event_id != null && r.match_id === a.p_match_id && r.client_event_id === a.p_client_event_id;
      if (events.some(dup)) return { status: "duplicate" };
      const b = bump(a.p_match_id, a.p_expected_version);
      if (b.status !== "ok") return b;
      events.push({
        id: randomUUID(),
        match_id: a.p_match_id,
        team: a.p_team,
        points: a.p_points,
        scorer_id: a.p_scorer_id,
        source: "manual",
        status: "confirmed",
        detail: a.p_detail ?? {},
        event_key: null,
        occurred_at_ms: a.p_occurred_at_ms,
        confirmed_by: a.p_confirmed_by,
        client_event_id: a.p_client_event_id,
      });
      return b;
    },
    scoring_update_event: (a: Row) => {
      hooks.beforeRpc?.("scoring_update_event");
      const b = bump(a.p_match_id, a.p_expected_version);
      if (b.status !== "ok") return b;
      const row = tables().score_events!.find(
        (r) => r.id === a.p_event_id && r.match_id === a.p_match_id && r.status === a.p_expected_status,
      );
      if (!row) {
        unbump(a.p_match_id);
        return { status: "conflict" };
      }
      Object.assign(row, {
        team: a.p_team,
        points: a.p_points,
        scorer_id: a.p_scorer_id,
        status: a.p_status,
        detail: a.p_detail ?? {},
        confirmed_by: a.p_confirmed_by,
      });
      return b;
    },
    scoring_add_foul: (a: Row) => {
      hooks.beforeRpc?.("scoring_add_foul");
      const open = lockOpen(a.p_match_id);
      if (open !== "open") return { status: open };
      const foul = {
        id: randomUUID(),
        match_id: a.p_match_id,
        player_id: a.p_player_id,
        kind: a.p_kind ?? null,
        created_at: new Date().toISOString(),
      };
      tables().fouls!.push(foul);
      return { status: "ok", foul };
    },
    scoring_set_player_points: (a: Row) => {
      hooks.beforeRpc?.("scoring_set_player_points");
      const open = lockOpen(a.p_match_id);
      if (open !== "open") return { status: open };
      const rows = tables().player_match_stats!;
      const row = rows.find((r) => r.match_id === a.p_match_id && r.user_id === a.p_user_id);
      if (row) Object.assign(row, { points: a.p_points, stats: a.p_stats ?? {} });
      else rows.push({ match_id: a.p_match_id, user_id: a.p_user_id, points: a.p_points, stats: a.p_stats ?? {} });
      return { status: "ok" };
    },
    scoring_reset_events: (a: Row) => {
      hooks.beforeRpc?.("scoring_reset_events");
      const b = bump(a.p_match_id, a.p_expected_version);
      if (b.status !== "ok") return b;
      for (const r of tables().score_events!) {
        if (r.match_id === a.p_match_id && ["suggested", "confirmed", "corrected"].includes(r.status as string)) {
          Object.assign(r, { status: "voided", confirmed_by: a.p_confirmed_by });
        }
      }
      return b;
    },
  };
}

interface SetupOptions {
  status?: string;
  bracketMatchId?: string | null;
}

function setup(sport: string, rules: Record<string, unknown> = {}, opts: SetupOptions = {}) {
  const hooks: { beforeRpc?: (name: string) => void } = {};
  // `fake` dirujuk lazily oleh tiruan SQL (dipanggil setelah inisialisasi selesai).
  const fake: ReturnType<typeof createFakeSupabase> = createFakeSupabase(
    {
      score_events: [],
      fouls: [],
      player_match_stats: [],
      score_versions: [],
      matches: [{ id: MATCH, sport, status: opts.status ?? "running" }],
    },
    scoringSql(() => fake.tables, hooks),
    { score_events: { detail: {}, scorer_id: null, event_key: null, occurred_at_ms: null } },
  );
  /** Bila diisi, menggantikan hasil rpc (misal galat Postgres dengan `code`). */
  const rpcOverride: { current?: (name: string, args: Row) => RpcResult | undefined } = {};
  const db = {
    from: fake.db.from,
    rpc: (name: string, args: Row) => {
      const overridden = rpcOverride.current?.(name, args);
      return overridden ? Promise.resolve(overridden) : fake.db.rpc(name, args);
    },
  };
  const publish = vi.fn();
  const ctx = { supabase: db, realtime: { publish, subscribe: vi.fn() } } as unknown as AppContext;
  const match = {
    // Status dibaca dari baris matches supaya test bisa menutup match di tengah jalan.
    getMatchSettings: vi.fn(async (id: string) => {
      const row = fake.tables.matches!.find((m) => m.id === id);
      if (!row) throw new AppError(404, "MATCH_NOT_FOUND", "x");
      return {
        id,
        sport,
        bracketMatchId: opts.bracketMatchId === undefined ? "bm1" : opts.bracketMatchId,
        createdBy: "coach",
        status: row.status,
        settings: { rules },
      } as never;
    }),
    assertCanViewMatch: vi.fn(async (_user: AuthUser, _id: string) => {}),
  };
  const bracket = {
    getBracketMatch: vi.fn(async () => ({ home: ["p-home"], away: ["p-away"] }) as never),
  };
  const accounts = {
    getProfileSummaries: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, display_name: `Nama ${id}`, photo_path: null, level: 0 })),
    ),
  };
  const svc = createScoringService(ctx, { match, bracket, accounts });
  const setMatchStatus = (status: string) => {
    fake.tables.matches![0]!.status = status;
  };
  return { svc, fake, publish, match, bracket, hooks, rpcOverride, setMatchStatus };
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: AppError) => e.code ?? e.message,
  );

const aiEvent = (id: string, type: string, payload: Record<string, unknown>): SuggestedEvent => ({
  event_id: id,
  match_id: MATCH,
  camera: "home",
  sport: "basketball",
  timestamp_ms: 1000,
  confidence: 0.9,
  type,
  payload,
});

describe("input manual", () => {
  it("basket: 2 dan 3 poin menambah tim yang benar", async () => {
    const { svc, publish } = setup("basketball");
    await svc.addScoreEvent(coach, MATCH, { kind: "basket_made", team: "home", points: 2, scorerId: "p-home" });
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "basket_made", team: "away", points: 3 });
    expect([board.score.home, board.score.away]).toEqual([2, 3]);
    expect(publish).toHaveBeenCalledWith(`match:${MATCH}`, expect.objectContaining({ type: "score" }));
  });

  it("hanya Coach pembuat match yang boleh menulis", async () => {
    const { svc } = setup("futsal");
    expect(await code(svc.addScoreEvent(otherCoach, MATCH, { kind: "goal", team: "home" }))).toBe("FORBIDDEN");
  });

  it("kejadian yang tidak berlaku dan pencetak di luar tim ditolak", async () => {
    const { svc } = setup("futsal");
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "point", team: "home" }))).toBe("EVENT_NOT_ALLOWED");
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", scorerId: "p-away" }))).toBe(
      "SCORER_NOT_IN_TEAM",
    );
  });

  it("setting Coach menimpa bawaan: skor final menolak kejadian tambahan", async () => {
    const { svc } = setup("futsal", { targetGoals: 1 });
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" });
    expect(board.finished).toBe(true);
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "away" }))).toBe("MATCH_FINISHED");
  });

  it("reset skor menandai kejadian aktif voided dan menjaga audit", async () => {
    const { svc, fake } = setup("basketball");
    await svc.addScoreEvent(coach, MATCH, { kind: "basket_made", team: "home", points: 2 });
    await svc.ingestSuggestedEvents([aiEvent("suggested-reset", "basket_made", {})]);

    const board = await svc.resetScoreboard(coach, MATCH);
    expect([board.score.home, board.score.away]).toEqual([0, 0]);
    expect(board.suggestions).toHaveLength(0);
    expect(fake.tables.score_events?.map((row) => row.status)).toEqual(["voided", "voided"]);
    expect(await code(svc.resetScoreboard(otherCoach, MATCH))).toBe("FORBIDDEN");
  });
});

describe("usulan AI", () => {
  it("idempoten: event_id sama dua kali tidak menambah usulan atau skor", async () => {
    const { svc, fake } = setup("basketball");
    const ev = aiEvent("e1", "basket_made", {});
    expect(await svc.ingestSuggestedEvents([ev])).toEqual([
      { eventId: "e1", status: "stored", scoreEventId: expect.any(String) },
    ]);
    expect(await svc.ingestSuggestedEvents([ev])).toEqual([{ eventId: "e1", status: "duplicate" }]);
    expect(fake.tables.score_events).toHaveLength(1);
    const board = await svc.getScoreboard(MATCH);
    expect([board.score.home, board.score.away]).toEqual([0, 0]);
    expect(board.suggestions).toHaveLength(1);
  });

  it("event tanpa match, bukan skor, atau tidak berlaku untuk cabang dilewati", async () => {
    const { svc } = setup("basketball");
    const results = await svc.ingestSuggestedEvents([
      { ...aiEvent("a", "basket_made", {}), match_id: null },
      aiEvent("b", "play_activity", { active_seconds: 30, players_detected: 4 }),
      aiEvent("c", "goal", {}),
      { ...aiEvent("d", "goal", {}), match_id: "22222222-2222-4222-8222-222222222222" },
    ]);
    expect(results.map((r) => (r.status === "skipped" ? r.reason : r.status))).toEqual([
      "NO_MATCH",
      "NOT_SCORING",
      "KIND_NOT_ALLOWED",
      "MATCH_NOT_FOUND",
    ]);
  });

  it("konfirmasi basket wajib memilih 2/3 dan tim, lalu dihitung", async () => {
    const { svc, fake } = setup("basketball");
    await svc.ingestSuggestedEvents([aiEvent("e1", "basket_made", { team_color: "blue" })]);
    const id = fake.tables.score_events![0]!.id as string;

    expect(await code(svc.reviewScoreEvent(coach, id, { action: "confirm", points: 3 }))).toBe("TEAM_REQUIRED");
    expect(await code(svc.reviewScoreEvent(coach, id, { action: "confirm", team: "home" }))).toBe("POINTS_REQUIRED");
    const board = await svc.reviewScoreEvent(coach, id, { action: "confirm", team: "home", points: 3 });
    expect([board.score.home, board.score.away]).toEqual([3, 0]);
    expect(board.suggestions).toHaveLength(0);
    expect(fake.tables.score_events![0]).toMatchObject({ status: "confirmed", points: 3, team: "home" });
  });

  it("warna baju dari setting dipakai sebagai tim usulan", async () => {
    const { svc, fake } = setup("basketball", { teamColors: { home: "Blue", away: "red" } });
    await svc.ingestSuggestedEvents([aiEvent("e1", "basket_made", { team_color: "blue" })]);
    expect(fake.tables.score_events![0]!.team).toBe("home");
  });

  it("koreksi dan pembatalan mengubah skor", async () => {
    const { svc, fake } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" });
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" });
    const [first, second] = fake.tables.score_events!.map((r) => r.id as string);

    let board = await svc.reviewScoreEvent(coach, first!, { action: "correct", team: "away" });
    expect([board.score.home, board.score.away]).toEqual([1, 1]);
    expect(fake.tables.score_events![0]!.status).toBe("corrected");

    board = await svc.voidScoreEvent(coach, second!);
    expect([board.score.home, board.score.away]).toEqual([0, 1]);
    expect(await code(svc.voidScoreEvent(coach, second!))).toBe("EVENT_VOIDED");
    expect(await code(svc.reviewScoreEvent(coach, first!, { action: "confirm" }))).toBe("EVENT_NOT_SUGGESTED");
  });
});

describe("statistik", () => {
  it("hanya menghitung kejadian confirmed/corrected, koreksi Coach menimpa poin", async () => {
    const { svc } = setup("basketball");
    await svc.addScoreEvent(coach, MATCH, {
      kind: "basket_made",
      team: "home",
      points: 3,
      scorerId: "p-home",
      action: "jump shot",
    });
    await svc.addScoreEvent(coach, MATCH, { kind: "basket_made", team: "home", points: 2, scorerId: "p-home" });
    await svc.ingestSuggestedEvents([aiEvent("e9", "basket_made", {})]);
    await svc.addFoul(coach, MATCH, { playerId: "p-away", kind: "blocking" });

    let stats = await svc.getMatchStats(MATCH);
    expect(stats.players.find((p) => p.userId === "p-home")).toMatchObject({
      points: 5,
      shots: { one: 0, two: 1, three: 1 },
      actions: { "jump shot": 1 },
      displayName: "Nama p-home",
    });
    expect(stats.players.find((p) => p.userId === "p-away")).toMatchObject({ points: 0, fouls: 1 });

    stats = await svc.setPlayerPoints(coach, MATCH, "p-away", { points: 4 });
    expect(stats.players.find((p) => p.userId === "p-away")).toMatchObject({ points: 4, pointsOverridden: true });

    expect(await svc.getUserStats("p-home")).toEqual([
      {
        sport: "basketball",
        matches: 1,
        points: 5,
        shots: { one: 0, two: 1, three: 1 },
        actions: { "jump shot": 1 },
        fouls: 0,
      },
    ]);
  });
});

describe("teamFromSuggestion", () => {
  it("kok jatuh di dalam sisi S memberi poin ke lawan S, di luar memberi poin ke S", () => {
    const landed = (in_bounds: boolean, side?: string) => aiEvent("x", "ball_landed", { in_bounds, side });
    expect(teamFromSuggestion(landed(true, "home"), {})).toBe("away");
    expect(teamFromSuggestion(landed(false, "home"), {})).toBe("home");
    expect(teamFromSuggestion(landed(true), {})).toBeNull();
  });
});

describe("B3: baca papan skor dan statistik hanya untuk yang berhak melihat match", () => {
  it("viewScoreboard dan viewMatchStats memakai match.assertCanViewMatch dan meneruskan 403", async () => {
    const { svc, match } = setup("futsal");
    match.assertCanViewMatch.mockRejectedValue(new AppError(403, "FORBIDDEN", "x"));
    expect(await code(svc.viewScoreboard(otherCoach, MATCH))).toBe("FORBIDDEN");
    expect(await code(svc.viewMatchStats(otherCoach, MATCH))).toBe("FORBIDDEN");
    expect(match.assertCanViewMatch).toHaveBeenCalledWith(otherCoach, MATCH);
    // Ditolak sebelum data skor dibaca.
    expect(match.getMatchSettings).not.toHaveBeenCalled();
  });

  it("yang berhak mendapat papan skor dan statistik", async () => {
    const { svc, match } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", scorerId: "p-home" });
    const board = await svc.viewScoreboard(coach, MATCH);
    expect([board.score.home, board.score.away]).toEqual([1, 0]);
    const stats = await svc.viewMatchStats(coach, MATCH);
    expect(stats.players.find((p) => p.userId === "p-home")?.points).toBe(1);
    expect(match.assertCanViewMatch).toHaveBeenCalledTimes(2);
  });
});

describe("B4: idempotensi clientEventId", () => {
  it("request ulang dengan clientEventId sama tidak menambah poin dan membalas papan skor terkini", async () => {
    const { svc, fake } = setup("basketball");
    const body = { kind: "basket_made" as const, team: "home" as const, points: 2 as const, clientEventId: CLIENT_A };
    const first = await svc.addScoreEvent(coach, MATCH, body);
    const replay = await svc.addScoreEvent(coach, MATCH, body);
    expect([first.score.home, replay.score.home]).toEqual([2, 2]);
    expect(fake.tables.score_events).toHaveLength(1);
    expect(fake.tables.score_events![0]!.client_event_id).toBe(CLIENT_A);
    // Replay dijawab dari cek awal, tanpa RPC kedua.
    expect(fake.rpcCalls.filter((c) => c.name === "scoring_add_event")).toHaveLength(1);
  });

  it("double tap bersamaan dengan clientEventId sama: hanya satu baris", async () => {
    const { svc, fake } = setup("basketball");
    const body = { kind: "basket_made" as const, team: "away" as const, points: 3 as const, clientEventId: CLIENT_A };
    const results = await Promise.all([svc.addScoreEvent(coach, MATCH, body), svc.addScoreEvent(coach, MATCH, body)]);
    expect(results.map((b) => b.score.away)).toEqual([3, 3]);
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("clientEventId berbeda tetap dua kejadian", async () => {
    const { svc, fake } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A });
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_B });
    expect(board.score.home).toBe(2);
    expect(fake.tables.score_events).toHaveLength(2);
  });

  it("pelanggaran indeks unik (23505) dari RPC dianggap duplikat, bukan galat", async () => {
    const { svc, fake, rpcOverride } = setup("futsal");
    rpcOverride.current = (name) => {
      if (name !== "scoring_add_event") return undefined;
      // Request kembar commit lebih dulu: barisnya ada, insert kita ditolak indeks unik.
      fake.tables.score_events!.push({
        id: "twin",
        match_id: MATCH,
        team: "home",
        points: 1,
        status: "confirmed",
        source: "manual",
        detail: { kind: "goal" },
        scorer_id: null,
        client_event_id: CLIENT_A,
        created_at: "2026-12-05T00:00:00.000Z",
      });
      return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    };
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A });
    expect(board.score.home).toBe(1);
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("request kembar bersamaan dengan clientEventId sama tapi isi berbeda: satu tersimpan, satu ditolak", async () => {
    const { svc, fake } = setup("futsal");
    const results = await Promise.all(
      [
        svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A }),
        svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "away", clientEventId: CLIENT_A }),
      ].map(code),
    );
    expect(results.sort()).toEqual(["CLIENT_EVENT_ID_REUSED", "ok"]);
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("RPC bilang duplikat tapi barisnya tidak terlihat: diulang, bukan dianggap tersimpan", async () => {
    const { svc, fake, rpcOverride } = setup("futsal");
    let calls = 0;
    rpcOverride.current = (name) => {
      if (name !== "scoring_add_event" || ++calls > 1) return undefined;
      return { data: { status: "duplicate" }, error: null };
    };
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A });
    expect(board.score.home).toBe(1);
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("23505 tanpa clientEventId tetap dilempar (tidak disembunyikan)", async () => {
    const { svc, rpcOverride } = setup("futsal");
    rpcOverride.current = () => ({ data: null, error: { code: "23505", message: "dup" } });
    await expect(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" })).rejects.toMatchObject({ code: "23505" });
  });

  it("clientEventId yang dipakai ulang untuk isi berbeda ditolak", async () => {
    const { svc, fake } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A });
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "away", clientEventId: CLIENT_A }))).toBe(
      "CLIENT_EVENT_ID_REUSED",
    );
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("clientEventId yang dipakai ulang dengan pencetak atau label aksi berbeda ditolak", async () => {
    const { svc, fake, bracket } = setup("basketball");
    const P1 = "33333333-3333-4333-8333-333333333333";
    const base = { kind: "basket_made" as const, team: "home" as const, points: 2 as const, clientEventId: CLIENT_A };
    bracket.getBracketMatch.mockResolvedValue({ home: ["p-home", P1], away: ["p-away"] } as never);
    await svc.addScoreEvent(coach, MATCH, { ...base, scorerId: P1, action: "layup" });
    expect(await code(svc.addScoreEvent(coach, MATCH, { ...base, scorerId: "p-home", action: "layup" }))).toBe(
      "CLIENT_EVENT_ID_REUSED",
    );
    expect(await code(svc.addScoreEvent(coach, MATCH, { ...base, action: "layup" }))).toBe("CLIENT_EVENT_ID_REUSED");
    expect(await code(svc.addScoreEvent(coach, MATCH, { ...base, scorerId: P1, action: "dunk" }))).toBe(
      "CLIENT_EVENT_ID_REUSED",
    );
    expect(await code(svc.addScoreEvent(coach, MATCH, { ...base, scorerId: P1 }))).toBe("CLIENT_EVENT_ID_REUSED");
    // Isi persis sama tetap replay.
    expect((await svc.addScoreEvent(coach, MATCH, { ...base, scorerId: P1, action: "layup" })).replayed).toBe(true);
    expect(fake.tables.score_events).toHaveLength(1);
  });

  it("respons menandai replay: aksi baru replayed=false, clientEventId yang sudah tersimpan replayed=true", async () => {
    const { svc } = setup("badminton");
    const body = { kind: "point" as const, team: "home" as const, clientEventId: CLIENT_A };
    expect((await svc.addScoreEvent(coach, MATCH, body)).replayed).toBe(false);
    const replay = await svc.addScoreEvent(coach, MATCH, body);
    expect(replay.replayed).toBe(true);
    expect(replay.score).toMatchObject((await svc.getScoreboard(MATCH)).score);
    expect((await svc.addScoreEvent(coach, MATCH, { ...body, clientEventId: CLIENT_B })).replayed).toBe(false);
  });

  it("schema: clientEventId opsional dan wajib UUID", () => {
    expect(addEventBody.safeParse({ kind: "goal", team: "home", clientEventId: CLIENT_A }).success).toBe(true);
    expect(addEventBody.safeParse({ kind: "goal", team: "home" }).success).toBe(true);
    expect(addEventBody.safeParse({ kind: "goal", team: "home", clientEventId: "tap-1" }).success).toBe(false);
  });
});

describe("B4: kontrol konkurensi versi skor", () => {
  it("versi bergeser di antara validasi dan tulis: muat ulang lalu validasi ulang dengan data terbaru", async () => {
    // Futsal sampai 1 gol: perangkat lain mencetak gol penentu tepat sebelum RPC kita.
    const { svc, fake, hooks } = setup("futsal", { targetGoals: 1 });
    let interfered = false;
    hooks.beforeRpc = () => {
      if (interfered) return;
      interfered = true;
      fake.tables.score_versions!.push({ match_id: MATCH, version: 1 });
      fake.tables.score_events!.push({
        id: "other-device",
        match_id: MATCH,
        team: "away",
        points: 1,
        status: "confirmed",
        source: "manual",
        detail: { kind: "goal" },
        scorer_id: null,
      });
    };
    // Snapshot lama (0-0) meloloskan validasi; tanpa versi, gol kedua akan ikut tersimpan.
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" }))).toBe("MATCH_FINISHED");
    expect(fake.tables.score_events!.map((r) => r.id)).toEqual(["other-device"]);
    expect(fake.rpcCalls.filter((c) => c.name === "scoring_add_event").map((c) => c.args.p_expected_version)).toEqual([0]);
  });

  it("konflik sesaat: percobaan kedua memakai versi baru dan berhasil", async () => {
    const { svc, fake, hooks } = setup("futsal");
    let interfered = false;
    hooks.beforeRpc = () => {
      if (interfered) return;
      interfered = true;
      fake.tables.score_versions!.push({ match_id: MATCH, version: 1 });
    };
    const board = await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home", clientEventId: CLIENT_A });
    expect(board.score.home).toBe(1);
    expect(fake.rpcCalls.map((c) => c.args.p_expected_version)).toEqual([0, 1]);
    expect(fake.tables.score_versions![0]!.version).toBe(2);
  });

  it(`versi terus bergeser: menyerah setelah ${SCORE_MUTATION_ATTEMPTS} percobaan dengan 409 SCORE_CONFLICT`, async () => {
    const { svc, fake, hooks } = setup("futsal");
    hooks.beforeRpc = () => {
      const v = (fake.tables.score_versions ??= []);
      if (v.length === 0) v.push({ match_id: MATCH, version: 0 });
      v[0]!.version = (v[0]!.version as number) + 1;
    };
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" }))).toBe("SCORE_CONFLICT");
    expect(fake.rpcCalls).toHaveLength(SCORE_MUTATION_ATTEMPTS);
    expect(fake.tables.score_events).toHaveLength(0);

    await svc.ingestSuggestedEvents([aiEvent("s1", "goal", {})]);
    const id = fake.tables.score_events![0]!.id as string;
    expect(await code(svc.reviewScoreEvent(coach, id, { action: "confirm", team: "home" }))).toBe("SCORE_CONFLICT");
    expect(await code(svc.voidScoreEvent(coach, id))).toBe("SCORE_CONFLICT");
    expect(await code(svc.resetScoreboard(coach, MATCH))).toBe("SCORE_CONFLICT");
    expect(fake.tables.score_events![0]!.status).toBe("suggested");
  });

  it("dua konfirmasi usulan yang sama bersamaan: hanya satu yang lolos, yang lain melihat status baru", async () => {
    const { svc, fake } = setup("futsal");
    await svc.ingestSuggestedEvents([aiEvent("s1", "goal", {})]);
    const id = fake.tables.score_events![0]!.id as string;
    const results = await Promise.all(
      [
        svc.reviewScoreEvent(coach, id, { action: "confirm", team: "home" }),
        svc.reviewScoreEvent(coach, id, { action: "confirm", team: "away" }),
      ].map(code),
    );
    expect(results.sort()).toEqual(["EVENT_NOT_SUGGESTED", "ok"]);
    const board = await svc.getScoreboard(MATCH);
    expect(board.score.home + board.score.away).toBe(1);
  });

  it("reset dan void mengirim versi yang divalidasi dan menaikkannya", async () => {
    const { svc, fake } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" });
    const id = fake.tables.score_events![0]!.id as string;
    await svc.voidScoreEvent(coach, id);
    await svc.resetScoreboard(coach, MATCH);
    expect(fake.rpcCalls.map((c) => [c.name, c.args.p_expected_version])).toEqual([
      ["scoring_add_event", 0],
      ["scoring_update_event", 1],
      ["scoring_reset_events", 2],
    ]);
    expect(fake.tables.score_versions![0]!.version).toBe(3);
  });

  it("hasil RPC yang tidak dikenal menjadi galat, bukan dianggap sukses", async () => {
    const { svc, rpcOverride } = setup("futsal");
    rpcOverride.current = () => ({ data: { status: "weird" }, error: null });
    await expect(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" })).rejects.toThrow(/tidak dikenal/);
  });
});

describe("B5: skor tidak bisa diubah setelah match ditutup", () => {
  it.each(["finished", "cancelled"])("match %s: semua mutasi ditolak 409 MATCH_CLOSED", async (status) => {
    const { svc, fake, setMatchStatus } = setup("futsal");
    await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" });
    const id = fake.tables.score_events![0]!.id as string;
    setMatchStatus(status);

    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "away" }))).toBe("MATCH_CLOSED");
    expect(await code(svc.reviewScoreEvent(coach, id, { action: "correct", team: "away" }))).toBe("MATCH_CLOSED");
    expect(await code(svc.voidScoreEvent(coach, id))).toBe("MATCH_CLOSED");
    expect(await code(svc.resetScoreboard(coach, MATCH))).toBe("MATCH_CLOSED");
    expect(await code(svc.setPlayerPoints(coach, MATCH, "p-home", { points: 9 }))).toBe("MATCH_CLOSED");
    expect(await code(svc.addFoul(coach, MATCH, { playerId: "p-home" }))).toBe("MATCH_CLOSED");

    expect(fake.tables.score_events!.map((r) => [r.team, r.status])).toEqual([["home", "confirmed"]]);
    expect(fake.tables.fouls).toHaveLength(0);
    expect(fake.tables.player_match_stats).toHaveLength(0);
  });

  it("match ditutup di antara validasi dan tulis: fungsi SQL menolak (closed)", async () => {
    const { svc, fake, hooks, setMatchStatus } = setup("futsal");
    hooks.beforeRpc = () => setMatchStatus("finished");
    expect(await code(svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" }))).toBe("MATCH_CLOSED");
    expect(fake.tables.score_events).toHaveLength(0);
  });

  it("match ditutup di antara cek dan tulis pelanggaran/poin pemain: fungsi SQL menolak (closed)", async () => {
    const { svc, fake, hooks, setMatchStatus, publish } = setup("basketball");
    hooks.beforeRpc = () => setMatchStatus("finished");
    expect(await code(svc.addFoul(coach, MATCH, { playerId: "p-home" }))).toBe("MATCH_CLOSED");
    setMatchStatus("running");
    hooks.beforeRpc = () => setMatchStatus("cancelled");
    expect(await code(svc.setPlayerPoints(coach, MATCH, "p-home", { points: 9 }))).toBe("MATCH_CLOSED");
    expect(fake.tables.fouls).toHaveLength(0);
    expect(fake.tables.player_match_stats).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(["scoring_add_foul", "scoring_set_player_points"]);
  });

  it("hasil fungsi SQL pelanggaran yang tidak dikenal menjadi galat, bukan dianggap sukses", async () => {
    const { svc, rpcOverride } = setup("basketball");
    rpcOverride.current = () => ({ data: { status: "ok" }, error: null });
    await expect(svc.addFoul(coach, MATCH, { playerId: "p-home" })).rejects.toThrow(/scoring_add_foul/);
    rpcOverride.current = () => ({ data: { status: "weird" }, error: null });
    await expect(svc.setPlayerPoints(coach, MATCH, "p-home", { points: 1 })).rejects.toThrow(/scoring_set_player_points/);
  });

  it("replay aksi yang sudah tersimpan tetap dibalas papan skor walau match sudah selesai", async () => {
    const { svc, setMatchStatus } = setup("futsal");
    const body = { kind: "goal" as const, team: "home" as const, clientEventId: CLIENT_A };
    await svc.addScoreEvent(coach, MATCH, body);
    setMatchStatus("finished");
    const board = await svc.addScoreEvent(coach, MATCH, body);
    expect(board.score.home).toBe(1);
    expect(board.matchStatus).toBe("finished");
  });

  it.each(["scheduled", "running", "paused"])("match %s: input skor tetap diterima", async (status) => {
    const { svc } = setup("futsal", {}, { status });
    expect((await svc.addScoreEvent(coach, MATCH, { kind: "goal", team: "home" })).score.home).toBe(1);
  });
});

describe("B11: pemain untuk poin manual dan pelanggaran harus peserta match", () => {
  it("bracket match: pemain di luar home/away ditolak 400 PLAYER_NOT_IN_MATCH", async () => {
    const { svc, fake } = setup("basketball");
    expect(await code(svc.setPlayerPoints(coach, MATCH, "stranger", { points: 10 }))).toBe("PLAYER_NOT_IN_MATCH");
    expect(await code(svc.addFoul(coach, MATCH, { playerId: "stranger" }))).toBe("PLAYER_NOT_IN_MATCH");
    expect(fake.tables.player_match_stats).toHaveLength(0);
    expect(fake.tables.fouls).toHaveLength(0);

    await svc.setPlayerPoints(coach, MATCH, "p-home", { points: 10 });
    await svc.addFoul(coach, MATCH, { playerId: "p-away" });
    expect(fake.tables.player_match_stats).toHaveLength(1);
    expect(fake.tables.fouls).toHaveLength(1);
  });

  it("match manual tanpa bracket (tanpa daftar pemain): perilaku lama dipertahankan", async () => {
    const { svc, fake, bracket } = setup("basketball", {}, { bracketMatchId: null });
    await svc.setPlayerPoints(coach, MATCH, "anyone", { points: 3 });
    await svc.addFoul(coach, MATCH, { playerId: "anyone" });
    expect(fake.tables.fouls).toHaveLength(1);
    expect(bracket.getBracketMatch).not.toHaveBeenCalled();
  });
});

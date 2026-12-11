import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../core/context";
import type { AuthUser } from "../../core/roles";
import type { WorkerApp } from "../../core/worker-app";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { routes } from "./routes";

const MATCH = "55555555-5555-4555-8555-555555555555";
const OWNER = "owner";
const STRANGER = "stranger";

type Handler = (request: { user?: AuthUser; params: unknown; body?: unknown }) => unknown;

/** WorkerApp minimal: menyimpan handler per method + path; requireRole tidak dipakai di sini. */
function fakeApp(ctx: AppContext) {
  const handlers = new Map<string, Handler>();
  const add = (method: string) => (path: string, optsOrHandler: unknown, handler?: unknown) =>
    handlers.set(`${method} ${path}`, (handler ?? optsOrHandler) as Handler);
  const app = {
    ctx,
    requireRole: () => async () => {},
    requireServiceKey: async () => {},
    registerLiveRoute: () => {},
    addContentTypeParser: () => {},
    addHook: () => {},
    get: add("GET"),
    post: add("POST"),
    put: add("PUT"),
    patch: add("PATCH"),
    delete: add("DELETE"),
  } as unknown as WorkerApp;
  return { app, handlers };
}

/** Rute scoring dengan createMatchApi/createBracketApi/createAccountsApi asli di atas fakeSupabase. */
async function build() {
  const fake = createFakeSupabase({
    matches: [
      {
        id: MATCH,
        bracket_match_id: null,
        created_by: OWNER,
        sport: "futsal",
        settings: {},
        runtime: {},
        status: "running",
        elapsed_seconds: 0,
        started_at: null,
        finished_at: null,
      },
    ],
    score_events: [],
    fouls: [],
    player_match_stats: [],
    device_sessions: [],
    session_devices: [],
    profiles: [],
  });
  const ctx = { supabase: fake.db, realtime: { publish: vi.fn() } } as unknown as AppContext;
  const { app, handlers } = fakeApp(ctx);
  await routes(app);
  return handlers;
}

const user = (id: string): AuthUser => ({ id, roles: ["user"] });

describe("B3: rute baca scoring memakai canViewMatch", () => {
  it.each(["GET /:matchId", "GET /:matchId/stats"])("%s: 403 untuk yang tidak berhak, data untuk pemilik", async (key) => {
    const handlers = await build();
    const handler = handlers.get(key)!;
    await expect(Promise.resolve(handler({ user: user(STRANGER), params: { matchId: MATCH } }))).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
    expect(await handler({ user: user(OWNER), params: { matchId: MATCH } })).toMatchObject({ matchId: MATCH });
  });

  it("GET /users/:userId/stats tetap terbuka untuk yang login (statistik profil)", async () => {
    const handlers = await build();
    const handler = handlers.get("GET /users/:userId/stats")!;
    expect(await handler({ user: user(STRANGER), params: { userId: "66666666-6666-4666-8666-666666666666" } })).toEqual([]);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../core/context";
import {
  authorizeLiveConnection,
  hashRealtimeTicket,
  WS_CLOSE_FORBIDDEN,
  type LiveRouteOptions,
} from "../../core/realtime";
import type { AuthUser } from "../../core/roles";
import type { WorkerApp } from "../../core/worker-app";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { routes } from "./routes";

// liveRoute asli membuat WebSocketPair (khusus Workers). Di sini hanya opsi yang dipasang rute
// yang ditangkap, lalu diuji lewat authorizeLiveConnection: fungsi yang sama dipakai liveRoute.
const captured = vi.hoisted(
  () => [] as { path: string; channelOf: (p: Record<string, string>) => string; options: LiveRouteOptions }[],
);
vi.mock("../../core/realtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/realtime")>();
  return {
    ...actual,
    liveRoute: (
      _app: WorkerApp,
      path: string,
      channelOf: (p: Record<string, string>) => string,
      options: LiveRouteOptions = {},
    ) => {
      captured.push({ path, channelOf, options });
    },
  };
});

const MATCH = "44444444-4444-4444-8444-444444444444";
const OWNER = "owner";
const STRANGER = "stranger";
const ticketOf = (seed: string) => seed.repeat(43).slice(0, 43);
const TICKETS: Record<string, string> = { [ticketOf("o")]: OWNER, [ticketOf("s")]: STRANGER };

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

async function build() {
  captured.length = 0;
  const consume = (args: Record<string, unknown>) => {
    for (const [ticket, user] of Object.entries(TICKETS)) {
      if (hashRealtimeTicket(ticket) === args.p_token_hash && args.p_channel === `match:${MATCH}`) return user;
    }
    return null;
  };
  const fake = createFakeSupabase(
    {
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
      user_roles: [
        { user_id: OWNER, role: "coach" },
        { user_id: STRANGER, role: "coach" },
      ],
      device_sessions: [],
      session_devices: [],
    },
    { realtime_ticket_consume: consume },
  );
  const ctx = { supabase: fake.db, realtime: { publish: vi.fn() } } as unknown as AppContext;
  const { app, handlers } = fakeApp(ctx);
  await routes(app);
  return { ctx, handlers };
}

const user = (id: string): AuthUser => ({ id, roles: ["user", "coach"] });

describe("B3: rute match memakai canViewMatch", () => {
  it("WS /:id/live memasang authorize: yang tidak berhak ditutup 4403, pemilik tersambung", async () => {
    const { ctx } = await build();
    const live = captured.find((c) => c.path === "/:id/live");
    expect(live?.options.authorize).toBeTypeOf("function");

    const denied = await authorizeLiveConnection(ctx, { ticket: ticketOf("s") }, { id: MATCH }, live!.channelOf, live!.options);
    expect(denied).toEqual({ ok: false, code: WS_CLOSE_FORBIDDEN, reason: "forbidden" });

    const allowed = await authorizeLiveConnection(ctx, { ticket: ticketOf("o") }, { id: MATCH }, live!.channelOf, live!.options);
    expect(allowed).toMatchObject({ ok: true, channel: `match:${MATCH}`, user: { id: OWNER } });
  });

  it("GET /:id: 403 untuk yang tidak berhak, detail untuk pemilik", async () => {
    const { handlers } = await build();
    const get = handlers.get("GET /:id")!;
    await expect(Promise.resolve(get({ user: user(STRANGER), params: { id: MATCH } }))).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
    expect(await get({ user: user(OWNER), params: { id: MATCH } })).toMatchObject({ id: MATCH, createdBy: OWNER });
  });
});

import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import type WebSocket from "ws";
import type { AppContext } from "../src/core/context";
import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  authorizeLiveConnection,
  hashRealtimeTicket,
  type LiveRouteOptions,
} from "../src/core/realtime";
import { createFakeSupabase } from "./fakeSupabase";
import { liveFastifyRoute } from "./fastify-live-route";
import { TestRealtimeHub } from "./realtime-hub";

const USER = "11111111-1111-4111-8111-111111111111";
const MATCH = "22222222-2222-4222-8222-222222222222";
const OTHER_MATCH = "33333333-3333-4333-8333-333333333333";
const CHANNEL = `match:${MATCH}`;

/** Tiket berformat sah (32 byte base64url = 43 karakter). */
const ticketOf = (seed: string) => seed.repeat(43).slice(0, 43);
const VALID = ticketOf("a");
const EXPIRED = ticketOf("b");
const OTHER_CHANNEL = ticketOf("c");
const SUPABASE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.signature";

type Ticket = { user_id: string; channel: string; expires_at: number; used_at: number | null };
type Outcome = { kind: "message"; data: unknown } | { kind: "close"; code: number };

let app: ReturnType<typeof Fastify> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Supabase tiruan: realtime_ticket_consume meniru fungsi SQL di
 * supabase/migrations/20261205090100_realtime_tickets.sql (tiket belum dipakai, belum
 * kedaluwarsa, kanal persis sama; pemakaian menandai used_at).
 */
function fakeContext() {
  const now = Date.now();
  const tickets = new Map<string, Ticket>([
    [hashRealtimeTicket(VALID), { user_id: USER, channel: CHANNEL, expires_at: now + 60_000, used_at: null }],
    [hashRealtimeTicket(EXPIRED), { user_id: USER, channel: CHANNEL, expires_at: now - 1, used_at: null }],
    [
      hashRealtimeTicket(OTHER_CHANNEL),
      { user_id: USER, channel: `match:${OTHER_MATCH}`, expires_at: now + 60_000, used_at: null },
    ],
  ]);
  const consume = vi.fn((args: Record<string, unknown>) => {
    const row = tickets.get(String(args.p_token_hash));
    if (!row || row.channel !== args.p_channel || row.used_at !== null || row.expires_at <= Date.now()) {
      return null;
    }
    row.used_at = Date.now();
    return row.user_id;
  });
  const fake = createFakeSupabase(
    { user_roles: [{ user_id: USER, role: "coach" }] },
    { realtime_ticket_consume: consume },
  );
  const getUser = vi.fn(async () => ({ data: { user: { id: USER } }, error: null }));
  const supabase = Object.assign(fake.db, { auth: { getUser } });
  return { supabase, consume, getUser, rpcCalls: fake.rpcCalls };
}

async function build(options: LiveRouteOptions = {}) {
  const fake = fakeContext();
  const realtime = new TestRealtimeHub();
  app = Fastify();
  app.decorate("ctx", { supabase: fake.supabase, realtime } as unknown as AppContext);
  await app.register(websocket);
  liveFastifyRoute(app, "/live/:id", (p) => `match:${p.id}`, options);
  await app.ready();
  return { ...fake, realtime };
}

/** Tunggu kejadian pertama dari server: pesan atau penutupan. Listener dipasang sebelum handshake selesai. */
async function connect(path: string): Promise<{ ws: WebSocket; outcome: Promise<Outcome> }> {
  let resolve!: (o: Outcome) => void;
  const outcome = new Promise<Outcome>((r) => (resolve = r));
  const ws = await app!.injectWS(
    path,
    {},
    {
      onInit(socket: WebSocket) {
        socket.on("message", (data: WebSocket.RawData) =>
          resolve({ kind: "message", data: JSON.parse(String(data)) }),
        );
        socket.on("close", (code: number) => resolve({ kind: "close", code }));
      },
    },
  );
  return { ws, outcome };
}

describe("liveRoute dengan ?ticket= (B8)", () => {
  it("tiket valid: subscribe ke kanal dan menerima siaran", async () => {
    const { realtime, consume } = await build();
    const { ws, outcome } = await connect(`/live/${MATCH}?ticket=${VALID}`);
    expect(await outcome).toEqual({ kind: "message", data: { type: "subscribed", channel: CHANNEL } });
    // Yang dikirim ke database hanya hash, dan untuk kanal hasil channelOf(params).
    expect(consume).toHaveBeenCalledWith({ p_token_hash: hashRealtimeTicket(VALID), p_channel: CHANNEL });

    const next = new Promise((r) => ws.once("message", (d) => r(JSON.parse(String(d)))));
    await realtime.publish(CHANNEL, { type: "score", home: 2 });
    expect(await next).toEqual({ type: "score", home: 2 });
    ws.terminate();
  });

  it("tiket dipakai ulang: koneksi kedua ditutup 4401", async () => {
    await build();
    const first = await connect(`/live/${MATCH}?ticket=${VALID}`);
    expect((await first.outcome).kind).toBe("message");
    first.ws.terminate();

    const second = await connect(`/live/${MATCH}?ticket=${VALID}`);
    expect(await second.outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
  });

  it("tiket kedaluwarsa: ditutup 4401", async () => {
    await build();
    const { outcome } = await connect(`/live/${MATCH}?ticket=${EXPIRED}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
  });

  it("tiket untuk kanal lain: ditutup 4401 dan tiketnya tidak hangus", async () => {
    const { consume } = await build();
    const { outcome } = await connect(`/live/${MATCH}?ticket=${OTHER_CHANNEL}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
    expect(consume).toHaveBeenCalledWith({
      p_token_hash: hashRealtimeTicket(OTHER_CHANNEL),
      p_channel: CHANNEL,
    });

    const right = await connect(`/live/${OTHER_MATCH}?ticket=${OTHER_CHANNEL}`);
    expect(await right.outcome).toEqual({
      kind: "message",
      data: { type: "subscribed", channel: `match:${OTHER_MATCH}` },
    });
    right.ws.terminate();
  });

  it("tanpa tiket: ditutup 4401 tanpa memanggil database", async () => {
    const { rpcCalls } = await build();
    const { outcome } = await connect(`/live/${MATCH}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
    expect(rpcCalls).toHaveLength(0);
  });

  it("?token= dengan token Supabase yang sah tidak lagi diterima", async () => {
    const { getUser, rpcCalls } = await build();
    const { outcome } = await connect(`/live/${MATCH}?token=${SUPABASE_JWT}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
    expect(getUser).not.toHaveBeenCalled();
    expect(rpcCalls).toHaveLength(0);
  });

  it("token Supabase yang ditaruh di ?ticket= ditolak tanpa memanggil database", async () => {
    const { getUser, rpcCalls } = await build();
    const { outcome } = await connect(`/live/${MATCH}?ticket=${SUPABASE_JWT}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_UNAUTHORIZED });
    expect(getUser).not.toHaveBeenCalled();
    expect(rpcCalls).toHaveLength(0);
  });

  it("authorize menolak: ditutup 4403 dengan role terbaru dari user_roles", async () => {
    const authorize = vi.fn(() => false);
    await build({ authorize });
    const { outcome } = await connect(`/live/${MATCH}?ticket=${VALID}`);
    expect(await outcome).toEqual({ kind: "close", code: WS_CLOSE_FORBIDDEN });
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(authorize).toHaveBeenCalledWith({ id: USER, roles: ["coach", "user"] }, { id: MATCH });
  });
});

describe("authorizeLiveConnection", () => {
  it("galat database dilempar, bukan dianggap tiket salah", async () => {
    const fake = createFakeSupabase({}, {}); // realtime_ticket_consume tidak ada -> error
    const ctx = { supabase: fake.db } as unknown as AppContext;
    await expect(
      authorizeLiveConnection(ctx, { ticket: VALID }, { id: MATCH }, (p) => `match:${p.id}`),
    ).rejects.toMatchObject({ message: expect.stringContaining("realtime_ticket_consume") });
  });

  it("query bukan string (misalnya ?ticket= ganda) ditolak 4401", async () => {
    const fake = createFakeSupabase();
    const ctx = { supabase: fake.db } as unknown as AppContext;
    const result = await authorizeLiveConnection(
      ctx,
      { ticket: [VALID, VALID] },
      { id: MATCH },
      (p) => `match:${p.id}`,
    );
    expect(result).toEqual({ ok: false, code: WS_CLOSE_UNAUTHORIZED, reason: "unauthorized" });
    expect(fake.rpcCalls).toHaveLength(0);
  });
});

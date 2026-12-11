import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app";
import type { AppContext } from "../../core/context";
import { hashRealtimeTicket, type RealtimeService } from "../../core/realtime";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { testEnv } from "../../../tests/helpers";
import { issueTicketBody } from "./schema";
import {
  TICKET_LIMIT_MAX,
  TICKET_LIMIT_SCOPE,
  TICKET_LIMIT_WINDOW_MS,
  TICKET_TTL_SECONDS,
  createRealtimeService,
  formatRetryWait,
} from "./service";

const USER = "11111111-1111-4111-8111-111111111111";
const MATCH = "22222222-2222-4222-8222-222222222222";
const SESSION = "44444444-4444-4444-8444-444444444444";
const VALID_JWT = "valid-supabase-jwt";

type Ticket = { user_id: string; channel: string; expires_at: number; used_at: number | null };

/** Tiruan core_rate_limit_consume (sliding window, migrasi 20261205090200) dengan jam dari Date.now(). */
function rateLimitRpc(store = new Map<string, number[]>()) {
  return {
    core_rate_limit_consume: vi.fn((args: Record<string, unknown>) => {
      const key = String(args.p_key);
      const max = Number(args.p_max);
      const windowMs = Number(args.p_window_seconds) * 1000;
      const now = Date.now();
      const hits = (store.get(key) ?? []).filter((t) => t > now - windowMs);
      if (hits.length >= max) {
        store.set(key, hits);
        return [{ allowed: false, retry_after_seconds: Math.ceil((hits[hits.length - max]! + windowMs - now) / 1000) }];
      }
      store.set(key, [...hits, now]);
      return [{ allowed: true, retry_after_seconds: 0 }];
    }),
  };
}

/** Supabase tiruan dengan auth.getUser + kedua RPC tiket, meniru fungsi SQL di migrasi realtime. */
function fakeSupabase() {
  const tickets = new Map<string, Ticket>();
  const issue = vi.fn((args: Record<string, unknown>) => {
    const expires = Date.now() + Number(args.p_ttl_seconds) * 1000;
    tickets.set(String(args.p_token_hash), {
      user_id: String(args.p_user_id),
      channel: String(args.p_channel),
      expires_at: expires,
      used_at: null,
    });
    return new Date(expires).toISOString();
  });
  const consume = vi.fn((args: Record<string, unknown>) => {
    const row = tickets.get(String(args.p_token_hash));
    if (!row || row.channel !== args.p_channel || row.used_at !== null || row.expires_at <= Date.now()) {
      return null;
    }
    row.used_at = Date.now();
    return row.user_id;
  });
  const rateLimit = rateLimitRpc();
  const fake = createFakeSupabase(
    {
      user_roles: [{ user_id: USER, role: "user" }],
      // Kanal match/:id/live memeriksa canViewMatch (audit B3): USER adalah pembuat match ini.
      matches: [
        {
          id: MATCH,
          bracket_match_id: null,
          created_by: USER,
          sport: "basketball",
          settings: {},
          runtime: {},
          status: "scheduled",
          elapsed_seconds: 0,
          started_at: null,
          finished_at: null,
        },
      ],
    },
    { realtime_ticket_issue: issue, realtime_ticket_consume: consume, ...rateLimit },
  );
  const getUser = vi.fn(async (token: string) =>
    token === VALID_JWT
      ? { data: { user: { id: USER } }, error: null }
      : { data: { user: null }, error: { message: "invalid JWT" } },
  );
  return {
    db: Object.assign(fake.db, { auth: { getUser } }),
    tickets,
    issue,
    consume,
    getUser,
    rateLimitConsume: rateLimit.core_rate_limit_consume,
  };
}

/** Realtime tiruan yang mencatat kanal tujuan koneksi (pengganti Durable Object). */
function recordingRealtime() {
  const connect = vi.fn(async (_request: Request, channel: string) =>
    Response.json({ connectedTo: channel }),
  );
  const realtime: RealtimeService = { publish: vi.fn(async () => undefined), connect };
  return { realtime, connect };
}

async function buildTestApp() {
  const supabase = fakeSupabase();
  const { realtime, connect } = recordingRealtime();
  const app = await buildApp({
    env: testEnv,
    supabase: supabase.db,
    realtime,
  } as unknown as AppContext);
  return { app, supabase, connect };
}

const auth = { authorization: `Bearer ${VALID_JWT}` };

describe("schema tiket realtime", () => {
  it("menerima hanya match:<uuid> dan devices:<uuid>", () => {
    expect(issueTicketBody.safeParse({ channel: `match:${MATCH}` }).success).toBe(true);
    expect(issueTicketBody.safeParse({ channel: `devices:${SESSION}` }).success).toBe(true);
    for (const channel of ["match:abc", "scoring:" + MATCH, `match:${MATCH}x`, "", `devices:${MATCH}:1`]) {
      expect(issueTicketBody.safeParse({ channel }).success).toBe(false);
    }
  });
});

describe("createRealtimeService.issueTicket", () => {
  it("menyimpan hanya sha256 tiket dengan TTL 60 detik", async () => {
    const supabase = fakeSupabase();
    const service = createRealtimeService({ supabase: supabase.db } as unknown as AppContext);
    const result = await service.issueTicket(USER, `match:${MATCH}`);

    expect(result.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(TICKET_TTL_SECONDS).toBe(60);
    expect(supabase.issue).toHaveBeenCalledWith({
      p_token_hash: hashRealtimeTicket(result.ticket),
      p_user_id: USER,
      p_channel: `match:${MATCH}`,
      p_ttl_seconds: 60,
    });
    expect([...supabase.tickets.keys()]).not.toContain(result.ticket);
    expect(Date.parse(result.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("tiap penerbitan menghasilkan tiket berbeda", async () => {
    const supabase = fakeSupabase();
    const service = createRealtimeService({ supabase: supabase.db } as unknown as AppContext);
    const a = await service.issueTicket(USER, `match:${MATCH}`);
    const b = await service.issueTicket(USER, `match:${MATCH}`);
    expect(a.ticket).not.toBe(b.ticket);
  });

  it("akun tanpa profil (FK 23503) dijawab PROFILE_REQUIRED, galat lain tetap dilempar", async () => {
    const fk = createFakeSupabase({}, {});
    const withError = (error: { code: string; message: string }) =>
      ({
        supabase: { ...fk.db, rpc: async () => ({ data: null, error }) },
      }) as unknown as AppContext;
    const limiter = { consume: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })), refund: vi.fn() };

    await expect(
      createRealtimeService(withError({ code: "23503", message: "fk" }), { limiter }).issueTicket(USER, `match:${MATCH}`),
    ).rejects.toMatchObject({ status: 409, code: "PROFILE_REQUIRED" });
    await expect(
      createRealtimeService(withError({ code: "57014", message: "timeout" }), { limiter }).issueTicket(USER, `match:${MATCH}`),
    ).rejects.toMatchObject({ message: "timeout" });
  });

  it("dibatasi per user: 60 tiket per menit, berikutnya 429 tanpa insert", async () => {
    const supabase = fakeSupabase();
    const service = createRealtimeService({ supabase: supabase.db } as unknown as AppContext);
    expect(TICKET_LIMIT_MAX).toBe(60);
    expect(TICKET_LIMIT_WINDOW_MS).toBe(60_000);
    for (let i = 0; i < TICKET_LIMIT_MAX; i += 1) {
      await service.issueTicket(USER, `match:${MATCH}`);
    }
    expect(supabase.issue).toHaveBeenCalledTimes(TICKET_LIMIT_MAX);

    await expect(service.issueTicket(USER, `devices:${SESSION}`)).rejects.toMatchObject({
      status: 429,
      code: "TOO_MANY_REQUESTS",
      message: expect.stringMatching(/^Terlalu banyak permintaan siaran langsung, coba lagi dalam \d+ (detik|menit)$/),
    });
    expect(supabase.issue).toHaveBeenCalledTimes(TICKET_LIMIT_MAX);
    expect(supabase.rateLimitConsume).toHaveBeenLastCalledWith({
      p_key: `${TICKET_LIMIT_SCOPE}:${USER}`,
      p_max: TICKET_LIMIT_MAX,
      p_window_seconds: 60,
    });

    // User lain punya kuota sendiri.
    const other = "33333333-3333-4333-8333-333333333333";
    await expect(service.issueTicket(other, `match:${MATCH}`)).resolves.toMatchObject({ ticket: expect.any(String) });
  });

  it("pesan 429 memakai lama tunggu dari limiter, minimal 1 detik", async () => {
    const supabase = fakeSupabase();
    const limiter = { consume: vi.fn(async () => ({ allowed: false, retryAfterSeconds: 42 })), refund: vi.fn() };
    const service = createRealtimeService({ supabase: supabase.db } as unknown as AppContext, { limiter });
    await expect(service.issueTicket(USER, `match:${MATCH}`)).rejects.toMatchObject({
      status: 429,
      code: "TOO_MANY_REQUESTS",
      message: "Terlalu banyak permintaan siaran langsung, coba lagi dalam 42 detik",
    });
    expect(limiter.consume).toHaveBeenCalledWith(USER);
    expect(supabase.issue).not.toHaveBeenCalled();

    expect(formatRetryWait(0)).toBe("1 detik");
    expect(formatRetryWait(0.2)).toBe("1 detik");
    expect(formatRetryWait(59)).toBe("59 detik");
    expect(formatRetryWait(60)).toBe("1 menit");
    expect(formatRetryWait(61)).toBe("2 menit");
  });

  it("limiter gagal (error database): tiket tidak diterbitkan (fail-closed)", async () => {
    const supabase = fakeSupabase();
    const limiter = {
      consume: vi.fn(async () => {
        throw new Error("db down");
      }),
      refund: vi.fn(),
    };
    const service = createRealtimeService({ supabase: supabase.db } as unknown as AppContext, { limiter });
    await expect(service.issueTicket(USER, `match:${MATCH}`)).rejects.toThrow("db down");
    expect(supabase.issue).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/realtime/tickets", () => {
  it("tanpa login: 401", async () => {
    const { app } = await buildTestApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/realtime/tickets",
      payload: { channel: `match:${MATCH}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("kanal tidak valid: 400 VALIDATION_ERROR", async () => {
    const { app, supabase } = await buildTestApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/realtime/tickets",
      headers: auth,
      payload: { channel: "match:not-a-uuid" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
    expect(supabase.issue).not.toHaveBeenCalled();
  });

  it("login: 201 { ticket, expiresAt }", async () => {
    const { app } = await buildTestApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/realtime/tickets",
      headers: auth,
      payload: { channel: `match:${MATCH}` },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { ticket: string; expiresAt: string };
    expect(body.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Number.isNaN(Date.parse(body.expiresAt))).toBe(false);
  });

  it("melewati batas per user: 429 TOO_MANY_REQUESTS", async () => {
    const { app, supabase } = await buildTestApp();
    const post = () =>
      app.inject({
        method: "POST",
        url: "/api/v1/realtime/tickets",
        headers: auth,
        payload: { channel: `match:${MATCH}` },
      });
    for (let i = 0; i < TICKET_LIMIT_MAX; i += 1) {
      expect((await post()).statusCode).toBe(201);
    }
    const res = await post();
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("TOO_MANY_REQUESTS");
    expect(supabase.issue).toHaveBeenCalledTimes(TICKET_LIMIT_MAX);
  });
});

describe("liveRoute produksi (Hono) dengan tiket", () => {
  it("tiket dari endpoint membuka kanal match yang sama, tanpa token di URL", async () => {
    const { app, connect, supabase } = await buildTestApp();
    const issued = await app.inject({
      method: "POST",
      url: "/api/v1/realtime/tickets",
      headers: auth,
      payload: { channel: `match:${MATCH}` },
    });
    const { ticket } = issued.json() as { ticket: string };
    supabase.getUser.mockClear();

    const res = await app.inject({ method: "GET", url: `/api/v1/match/${MATCH}/live?ticket=${ticket}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ connectedTo: `match:${MATCH}` });
    expect(connect).toHaveBeenCalledTimes(1);
    // WS tidak memverifikasi token Supabase; identitas berasal dari tiket.
    expect(supabase.getUser).not.toHaveBeenCalled();
    expect(supabase.consume).toHaveBeenCalledWith({
      p_token_hash: hashRealtimeTicket(ticket),
      p_channel: `match:${MATCH}`,
    });
  });
});

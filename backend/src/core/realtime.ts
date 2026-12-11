import { createHash } from "node:crypto";
import { resolveUserById } from "./auth";
import type { AppContext } from "./context";
import type { AuthUser } from "./roles";
import type { WorkerApp } from "./worker-app";

export interface RealtimeService {
  publish(channel: string, message: unknown): Promise<void>;
  connect(request: Request, channel: string): Promise<Response>;
}

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

export class DurableRealtimeClient implements RealtimeService {
  constructor(private readonly namespace: DurableObjectNamespace) {}

  async publish(channel: string, message: unknown) {
    const request = new Request("https://realtime.internal/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
    });
    const response = await this.stub(channel).fetch(request);
    if (!response.ok) throw new Error(`Realtime publish failed with status ${response.status}`);
  }

  connect(request: Request, channel: string) {
    return this.stub(channel).fetch(request);
  }

  private stub(channel: string) {
    return this.namespace.get(this.namespace.idFromName(channel));
  }
}

/** Kode tutup WebSocket (rentang 4000-4999 bebas dipakai aplikasi), meniru 401/403 HTTP. */
export const WS_CLOSE_UNAUTHORIZED = 4401;
export const WS_CLOSE_FORBIDDEN = 4403;

export interface LiveRouteOptions {
  /**
   * Cek akses tambahan per kanal setelah tiket valid, misalnya hanya peserta match.
   * Dijalankan tepat sekali saat connect, dengan data terbaru. Tanpa ini, semua user yang
   * memegang tiket sah untuk kanal tersebut boleh subscribe.
   * TODO(decision): siapa yang boleh menonton kanal match dan sesi device.
   */
  authorize?: (user: AuthUser, params: Record<string, string>) => boolean | Promise<boolean>;
}

/** Tiket = 32 byte acak dalam base64url (43 karakter, tanpa padding). */
const TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Hash tiket yang disimpan di realtime_tickets.token_hash. Tiket polos tidak pernah disimpan. */
export function hashRealtimeTicket(ticket: string): string {
  return createHash("sha256").update(ticket, "utf8").digest("hex");
}

export type LiveAuthResult =
  | { ok: true; user: AuthUser; channel: string }
  | { ok: false; code: typeof WS_CLOSE_UNAUTHORIZED | typeof WS_CLOSE_FORBIDDEN; reason: string };

/**
 * Validasi koneksi WebSocket: pakai tiket `?ticket=` (sekali pakai, terikat kanal, 60 detik)
 * untuk kanal hasil channelOf(params), lalu jalankan options.authorize.
 * `?token=` (token Supabase di URL) sengaja tidak didukung lagi karena bocor ke log proxy/CDN.
 * Galat database dilempar (bukan dianggap tiket salah) supaya tidak tersembunyi.
 */
export async function authorizeLiveConnection(
  ctx: AppContext,
  query: Record<string, unknown> | undefined,
  params: Record<string, string>,
  channelOf: (params: Record<string, string>) => string,
  options: LiveRouteOptions = {},
): Promise<LiveAuthResult> {
  const ticket = typeof query?.ticket === "string" ? query.ticket : undefined;
  if (!ticket || !TICKET_PATTERN.test(ticket)) {
    return { ok: false, code: WS_CLOSE_UNAUTHORIZED, reason: "unauthorized" };
  }

  const channel = channelOf(params);
  const { data: userId, error } = await ctx.supabase.rpc("realtime_ticket_consume", {
    p_token_hash: hashRealtimeTicket(ticket),
    p_channel: channel,
  });
  if (error) throw error;
  if (typeof userId !== "string" || userId.length === 0) {
    return { ok: false, code: WS_CLOSE_UNAUTHORIZED, reason: "unauthorized" };
  }

  const user = await resolveUserById(ctx, userId);
  if (options.authorize && !(await options.authorize(user, params))) {
    return { ok: false, code: WS_CLOSE_FORBIDDEN, reason: "forbidden" };
  }
  return { ok: true, user, channel };
}

interface WorkerWebSocket {
  accept(): void;
  close(code?: number, reason?: string): void;
}

interface WorkerWebSocketPair {
  0: WorkerWebSocket;
  1: WorkerWebSocket;
}

interface WorkerWebSocketPairConstructor {
  new (): WorkerWebSocketPair;
}

function closeWebSocket(code: number, reason: string): Response {
  const Pair = (
    globalThis as typeof globalThis & {
      WebSocketPair: WorkerWebSocketPairConstructor;
    }
  ).WebSocketPair;
  const pair = new Pair();
  pair[1].accept();
  pair[1].close(code, reason);
  return new Response(null, {
    status: 101,
    webSocket: pair[0],
  } as ResponseInit & { webSocket: WorkerWebSocket });
}

/**
 * Rute WebSocket. Klien minta tiket dulu lewat POST /api/v1/realtime/tickets { channel },
 * lalu membuka `<path>?ticket=<tiket>`. Tiket tidak sah, kedaluwarsa, sudah dipakai, atau untuk
 * kanal lain: ditutup 4401. Ditolak options.authorize: ditutup 4403.
 */
export function liveRoute(
  app: WorkerApp,
  path: string,
  channelOf: (params: Record<string, string>) => string,
  options: LiveRouteOptions = {},
) {
  app.registerLiveRoute(path, async (request) => {
    const params = request.params as Record<string, string>;
    const result = await authorizeLiveConnection(app.ctx, request.query, params, channelOf, options);
    if (!result.ok) return closeWebSocket(result.code, result.reason);
    return app.ctx.realtime.connect(request.raw, result.channel);
  });
}

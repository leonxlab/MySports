import { resolveUser } from "./auth";
import type { AppContext } from "./context";
import { AppError, forbidden } from "./errors";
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
   * Cek akses tambahan per kanal setelah token valid, misalnya hanya peserta match.
   * Tanpa ini, semua user yang login boleh subscribe.
   * TODO(decision): siapa yang boleh menonton kanal match dan sesi device.
   */
  authorize?: (user: AuthUser, params: Record<string, string>) => boolean | Promise<boolean>;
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

/** Klien mengirim token Supabase lewat `?token=` karena WebSocket browser tidak memasang Authorization. */
export function liveRoute(
  app: WorkerApp,
  path: string,
  channelOf: (params: Record<string, string>) => string,
  options: LiveRouteOptions = {},
) {
  app.registerLiveRoute(path, async (request) => {
    const params = request.params as Record<string, string>;
    const token = typeof request.query.token === "string" ? request.query.token : undefined;
    let user: AuthUser;
    try {
      user = await resolveUser(app.ctx, token);
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        return closeWebSocket(WS_CLOSE_UNAUTHORIZED, "unauthorized");
      }
      throw error;
    }
    if (options.authorize && !(await options.authorize(user, params))) {
      return closeWebSocket(WS_CLOSE_FORBIDDEN, "forbidden");
    }
    return app.ctx.realtime.connect(request.raw, channelOf(params));
  });
}

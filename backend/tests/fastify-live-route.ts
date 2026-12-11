import type { FastifyInstance } from "fastify";
import { authorizeLiveConnection, type LiveRouteOptions } from "../src/core/realtime";
import { TestRealtimeHub } from "./realtime-hub";

/**
 * Padanan liveRoute (core/realtime.ts) untuk Fastify + @fastify/websocket di test.
 * Validasi tiket dan authorize memakai fungsi yang sama dengan produksi (authorizeLiveConnection),
 * hanya cara menutup/menyambung socket yang berbeda.
 */
export function liveFastifyRoute(
  app: FastifyInstance,
  path: string,
  channelOf: (params: Record<string, string>) => string,
  options: LiveRouteOptions = {},
) {
  app.get(path, { websocket: true }, async (socket, request) => {
    const params = request.params as Record<string, string>;
    const query = request.query as Record<string, unknown> | undefined;

    let result: Awaited<ReturnType<typeof authorizeLiveConnection>>;
    try {
      result = await authorizeLiveConnection(app.ctx, query, params, channelOf, options);
    } catch (error) {
      request.log.error({ error }, "validasi WebSocket gagal");
      socket.close(1011, "internal error");
      return;
    }
    if (!result.ok) {
      socket.close(result.code, result.reason);
      return;
    }

    if (!(app.ctx.realtime instanceof TestRealtimeHub)) {
      socket.close(1011, "realtime adapter unavailable");
      return;
    }
    app.ctx.realtime.subscribe(result.channel, socket);
    socket.send(JSON.stringify({ type: "subscribed", channel: result.channel }));
  });
}

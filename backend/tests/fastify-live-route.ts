import type { FastifyInstance } from "fastify";
import { resolveUser } from "../src/core/auth";
import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  type LiveRouteOptions,
} from "../src/core/realtime";
import type { AuthUser } from "../src/core/roles";
import { TestRealtimeHub } from "./realtime-hub";

export function liveFastifyRoute(
  app: FastifyInstance,
  path: string,
  channelOf: (params: Record<string, string>) => string,
  options: LiveRouteOptions = {},
) {
  app.get(path, { websocket: true }, async (socket, request) => {
    const params = request.params as Record<string, string>;
    const token = (request.query as { token?: string } | undefined)?.token;

    let user: AuthUser;
    try {
      user = await resolveUser(app.ctx, token);
    } catch {
      socket.close(WS_CLOSE_UNAUTHORIZED, "unauthorized");
      return;
    }
    if (options.authorize && !(await options.authorize(user, params))) {
      socket.close(WS_CLOSE_FORBIDDEN, "forbidden");
      return;
    }

    const channel = channelOf(params);
    if (!(app.ctx.realtime instanceof TestRealtimeHub)) {
      socket.close(1011, "realtime adapter unavailable");
      return;
    }
    app.ctx.realtime.subscribe(channel, socket);
    socket.send(JSON.stringify({ type: "subscribed", channel }));
  });
}

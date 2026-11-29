/// <reference path="./cloudflare-workers.d.ts" />
import { DurableObject } from "cloudflare:workers";
import { broadcastRealtime, realtimeChannelFromPath } from "./realtime-channel";

export class RealtimeDurableObject extends DurableObject<Record<string, never>> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/publish") {
      broadcastRealtime(this.ctx.getWebSockets(), await request.json());
      return new Response(null, { status: 204 });
    }

    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Not Found", { status: 404 });
    }

    const channel = realtimeChannelFromPath(url.pathname);
    if (!channel) return new Response("Unknown realtime channel", { status: 404 });

    const Pair = (
      globalThis as typeof globalThis & {
        WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };
      }
    ).WebSocketPair;
    const pair = new Pair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "subscribed", channel }));

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: WebSocket });
  }
}

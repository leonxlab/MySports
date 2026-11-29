import type { WebSocket } from "ws";
import type { RealtimeService } from "../src/core/realtime";

export class TestRealtimeHub implements RealtimeService {
  private readonly channels = new Map<string, Set<WebSocket>>();

  subscribe(channel: string, socket: WebSocket) {
    if (!this.channels.has(channel)) this.channels.set(channel, new Set());
    this.channels.get(channel)!.add(socket);
    socket.on("close", () => this.channels.get(channel)?.delete(socket));
  }

  async publish(channel: string, message: unknown) {
    const data = JSON.stringify(message);
    this.channels.get(channel)?.forEach((socket) => {
      if (socket.readyState === socket.OPEN) socket.send(data);
    });
  }

  async connect() {
    return new Response("Realtime is only available in Cloudflare preview", { status: 501 });
  }
}

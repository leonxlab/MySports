import { describe, expect, it, vi } from "vitest";
import { DurableRealtimeClient } from "./realtime";
import { broadcastRealtime, realtimeChannelFromPath } from "./realtime-channel";

describe("DurableRealtimeClient", () => {
  it("publishes events to the channel Durable Object and propagates failures", async () => {
    const fetch = vi.fn(async (_request: Request) => new Response(null, { status: 204 }));
    const namespace = {
      idFromName: vi.fn((name: string) => `id:${name}`),
      get: vi.fn(() => ({ fetch })),
    };
    const client = new DurableRealtimeClient(namespace);

    await client.publish("match:m1", { type: "score", home: 2 });

    expect(namespace.idFromName).toHaveBeenCalledWith("match:m1");
    expect(fetch).toHaveBeenCalledOnce();
    const request = fetch.mock.calls[0][0];
    expect(new URL(request.url).pathname).toBe("/publish");
    await expect(request.json()).resolves.toEqual({ type: "score", home: 2 });

    const failedClient = new DurableRealtimeClient({
      idFromName: () => "id:match:m1",
      get: () => ({ fetch: async () => new Response(null, { status: 503 }) }),
    });
    await expect(failedClient.publish("match:m1", { type: "score" })).rejects.toThrow(
      "Realtime publish failed with status 503",
    );
  });

  it("forwards the original WebSocket request to the channel Durable Object", async () => {
    const fetch = vi.fn(async (_request: Request) => new Response(null, { status: 200 }));
    const namespace = {
      idFromName: vi.fn((name: string) => `id:${name}`),
      get: vi.fn(() => ({ fetch })),
    };
    const client = new DurableRealtimeClient(namespace);
    const request = new Request("https://app.example/api/v1/match/m1/live?ticket=sample");

    await client.connect(request, "match:m1");

    const forwarded = fetch.mock.calls[0][0];
    expect(forwarded.url).toBe(request.url);
    expect(namespace.idFromName).toHaveBeenCalledWith("match:m1");
  });
});

describe("realtime channel helpers", () => {
  it("maps live API paths to the same channel names used by services", () => {
    expect(realtimeChannelFromPath("/api/v1/match/m1/live")).toBe("match:m1");
    expect(realtimeChannelFromPath("/api/v1/devices/sessions/s1/live")).toBe("devices:s1");
    expect(realtimeChannelFromPath("/api/v1/unknown/s1/live")).toBeNull();
  });

  it("broadcasts to open sockets and skips closed sockets", () => {
    const openSocket = { readyState: 1, send: vi.fn(), close: vi.fn() };
    const closedSocket = { readyState: 3, send: vi.fn(), close: vi.fn() };
    broadcastRealtime([openSocket, closedSocket], { type: "score", home: 2 });
    expect(openSocket.send).toHaveBeenCalledWith('{"type":"score","home":2}');
    expect(closedSocket.send).not.toHaveBeenCalled();
  });
});

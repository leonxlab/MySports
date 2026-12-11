import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api-client";
import {
  BACKOFF_MAX_MS,
  STABLE_CONNECTION_MS,
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHORIZED,
  backoffDelay,
  buildLiveUrl,
  connectRealtime,
  shouldReconnect,
  ticketFailureStatus,
  type RealtimeDeps,
  type RealtimeSocket,
  type RealtimeStatus,
} from "./realtime";

const MATCH = "22222222-2222-4222-8222-222222222222";

describe("buildLiveUrl", () => {
  it("http -> ws, https -> wss, dengan ?ticket= dan tanpa token", () => {
    expect(buildLiveUrl("http://localhost:3001", `/match/${MATCH}/live`, "abc")).toBe(
      `ws://localhost:3001/api/v1/match/${MATCH}/live?ticket=abc`,
    );
    expect(buildLiveUrl("https://api.peluit.example/", "devices/sessions/s1/live", "t-_1")).toBe(
      "wss://api.peluit.example/api/v1/devices/sessions/s1/live?ticket=t-_1",
    );
  });

  it("meng-encode tiket", () => {
    expect(buildLiveUrl("https://api.example", "/match/m/live", "a+b/c=")).toBe(
      "wss://api.example/api/v1/match/m/live?ticket=a%2Bb%2Fc%3D",
    );
  });
});

describe("backoffDelay", () => {
  it("eksponensial dengan jitter: setengah batas tetap + setengah acak", () => {
    expect(backoffDelay(0, () => 0)).toBe(500);
    expect(backoffDelay(0, () => 1)).toBe(1_000);
    expect(backoffDelay(1, () => 0)).toBe(1_000);
    expect(backoffDelay(2, () => 1)).toBe(4_000);
    expect(backoffDelay(3, () => 0.5)).toBe(6_000);
  });

  it("dibatasi 30 detik dan tidak pernah nol", () => {
    for (const attempt of [5, 6, 10, 50, 1_000]) {
      expect(backoffDelay(attempt, () => 1)).toBe(BACKOFF_MAX_MS);
      expect(backoffDelay(attempt, () => 0)).toBe(BACKOFF_MAX_MS / 2);
    }
    expect(backoffDelay(-3, () => 0)).toBe(500);
  });
});

describe("shouldReconnect", () => {
  it("berhenti hanya untuk 4403 (tidak berhak)", () => {
    expect(shouldReconnect(WS_CLOSE_FORBIDDEN)).toBe(false);
    expect(shouldReconnect(WS_CLOSE_UNAUTHORIZED)).toBe(true); // tiket kedaluwarsa: minta tiket baru
    expect(shouldReconnect(1006)).toBe(true);
    expect(shouldReconnect(1000)).toBe(true);
    expect(shouldReconnect(1011)).toBe(true);
  });
});

describe("ticketFailureStatus", () => {
  it("galat permanen menghentikan sambung ulang, galat sementara dicoba lagi", () => {
    expect(ticketFailureStatus(new ApiError(401, "UNAUTHORIZED", "Login dulu"))).toBe("unavailable");
    expect(ticketFailureStatus(new ApiError(409, "PROFILE_REQUIRED", "profil"))).toBe("unavailable");
    expect(ticketFailureStatus(new ApiError(400, "VALIDATION_ERROR", "kanal"))).toBe("unavailable");
    expect(ticketFailureStatus(new ApiError(403, "FORBIDDEN", "no"))).toBe("forbidden");
    expect(ticketFailureStatus(new ApiError(429, "TOO_MANY", "pelan"))).toBeNull();
    expect(ticketFailureStatus(new ApiError(503, "UNAVAILABLE", "down"))).toBeNull();
    expect(ticketFailureStatus(new TypeError("Failed to fetch"))).toBeNull();
  });
});

class FakeSocket implements RealtimeSocket {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed: { code?: number } | null = null;
  constructor(public url: string) {}
  close(code?: number) {
    this.closed = { code };
  }
  serverSends(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent);
  }
  serverCloses(code: number) {
    this.onclose?.({ code } as CloseEvent);
  }
}

function harness(requestTicket: RealtimeDeps["requestTicket"] = async () => ({ ticket: "t", expiresAt: "" })) {
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const statuses: RealtimeStatus[] = [];
  const messages: unknown[] = [];
  let n = 0;
  const ticketMock = vi.fn(async (channel: string) => {
    const result = await requestTicket(channel);
    return { ...result, ticket: `${result.ticket}${n++}` };
  });
  const deps: RealtimeDeps = {
    requestTicket: ticketMock,
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    setTimeout: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimeout: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
    random: () => 0,
    apiUrl: "https://api.example",
  };
  const stop = connectRealtime(
    {
      channel: `match:${MATCH}`,
      path: `/match/${MATCH}/live`,
      onMessage: (m) => messages.push(m),
      onStatus: (s) => statuses.push(s),
    },
    deps,
  );
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const fireTimer = async () => {
    const t = timers.at(-1)!;
    t.fn();
    await flush();
  };
  return { sockets, timers, statuses, messages, ticketMock, stop, flush, fireTimer };
}

describe("connectRealtime", () => {
  it("minta tiket untuk kanal, buka WS dengan ?ticket=, teruskan pesan JSON", async () => {
    const h = harness();
    await h.flush();
    expect(h.ticketMock).toHaveBeenCalledWith(`match:${MATCH}`);
    expect(h.sockets[0].url).toBe(`wss://api.example/api/v1/match/${MATCH}/live?ticket=t0`);
    expect(h.sockets[0].url).not.toContain("token=");

    h.sockets[0].serverSends({ type: "subscribed", channel: `match:${MATCH}` });
    h.sockets[0].serverSends({ type: "match" });
    expect(h.messages).toEqual([{ type: "subscribed", channel: `match:${MATCH}` }, { type: "match" }]);
    expect(h.statuses).toEqual(["connecting", "open"]);
  });

  it("putus: sambung ulang dengan tiket baru dan jeda yang membesar", async () => {
    const h = harness();
    await h.flush();
    h.sockets[0].serverCloses(1006);
    expect(h.timers[0].ms).toBe(500);
    await h.fireTimer();
    expect(h.ticketMock).toHaveBeenCalledTimes(2);
    expect(h.sockets[1].url).toContain("ticket=t1");

    h.sockets[1].serverCloses(WS_CLOSE_UNAUTHORIZED); // tiket ditolak: coba lagi dengan tiket baru
    expect(h.timers[1].ms).toBe(1_000);
    await h.fireTimer();
    expect(h.sockets[2].url).toContain("ticket=t2");

    // Koneksi diterima lalu bertahan STABLE_CONNECTION_MS: backoff kembali dari awal.
    h.sockets[2].serverSends({ type: "subscribed" });
    expect(h.timers[2].ms).toBe(STABLE_CONNECTION_MS);
    await h.fireTimer();
    h.sockets[2].serverCloses(1001);
    expect(h.timers[3].ms).toBe(500);
    expect(h.statuses).toEqual(["connecting", "reconnecting", "reconnecting", "open", "reconnecting"]);
  });

  it("server menerima lalu langsung menutup: backoff tetap membesar (tidak reset di pesan pertama)", async () => {
    const h = harness();
    await h.flush();
    const reconnectDelays: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const socket = h.sockets[i];
      socket.serverSends({ type: "subscribed" });
      const stable = h.timers.at(-1)!;
      expect(stable.ms).toBe(STABLE_CONNECTION_MS);
      socket.serverCloses(1011);
      // Timer "stabil" dibatalkan saat socket tutup sebelum waktunya.
      expect(stable.cleared).toBe(true);
      reconnectDelays.push(h.timers.at(-1)!.ms);
      await h.fireTimer();
    }
    // random() = 0: setengah batas, 1 dtk * 2^n dibatasi 30 dtk.
    expect(reconnectDelays).toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(h.ticketMock).toHaveBeenCalledTimes(7);
  });

  it("4403: berhenti, status forbidden, tidak ada jadwal sambung ulang", async () => {
    const h = harness();
    await h.flush();
    h.sockets[0].serverCloses(WS_CLOSE_FORBIDDEN);
    expect(h.timers).toHaveLength(0);
    expect(h.statuses.at(-1)).toBe("forbidden");
    h.stop();
    expect(h.statuses.at(-1)).toBe("forbidden");
  });

  it("belum login (tiket 401): berhenti dengan status unavailable tanpa membuka WS", async () => {
    const h = harness(async () => {
      throw new ApiError(401, "UNAUTHORIZED", "Login dulu");
    });
    await h.flush();
    expect(h.sockets).toHaveLength(0);
    expect(h.timers).toHaveLength(0);
    expect(h.statuses).toEqual(["connecting", "unavailable"]);
  });

  it("tiket gagal sementara (jaringan): dicoba lagi dengan backoff", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let fail = true;
    const h = harness(async () => {
      if (fail) throw new TypeError("Failed to fetch");
      return { ticket: "ok", expiresAt: "" };
    });
    await h.flush();
    expect(h.sockets).toHaveLength(0);
    expect(h.timers).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    fail = false;
    await h.fireTimer();
    expect(h.sockets).toHaveLength(1);
    warn.mockRestore();
  });

  it("cleanup: menutup socket dan tidak menyambung ulang", async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    h.stop();
    expect(socket.closed).toEqual({ code: 1000 });
    socket.serverCloses(1000);
    expect(h.timers).toHaveLength(0);
    expect(h.statuses.at(-1)).toBe("closed");
  });

  it("cleanup saat menunggu jadwal: timer dibatalkan", async () => {
    const h = harness();
    await h.flush();
    h.sockets[0].serverCloses(1006);
    h.stop();
    expect(h.timers[0].cleared).toBe(true);
  });

  it("cleanup saat koneksi terbuka: timer koneksi stabil ikut dibatalkan", async () => {
    const h = harness();
    await h.flush();
    h.sockets[0].serverSends({ type: "subscribed" });
    h.stop();
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].cleared).toBe(true);
  });

  it("cleanup saat tiket masih diminta: WS tidak pernah dibuka", async () => {
    const h = harness();
    h.stop();
    await h.flush();
    expect(h.sockets).toHaveLength(0);
  });
});

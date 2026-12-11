import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createFakeSupabase } from "../../tests/fakeSupabase";
import { createPostgresAttemptLimiter, rateLimitKey } from "./rate-limit";

type RpcHandler = (args: Record<string, unknown>) => unknown;

/** Tiruan fungsi SQL core_rate_limit_consume/refund (sliding window) dengan jam yang bisa digeser. */
function slidingWindowRpc(clock: { now: number }, store = new Map<string, number[]>()): Record<string, RpcHandler> {
  return {
    core_rate_limit_consume: (args) => {
      const key = args.p_key as string;
      const max = args.p_max as number;
      const windowMs = (args.p_window_seconds as number) * 1000;
      const hits = (store.get(key) ?? []).filter((t) => t > clock.now - windowMs);
      if (hits.length >= max) {
        store.set(key, hits);
        return [{ allowed: false, retry_after_seconds: Math.ceil((hits[hits.length - max]! + windowMs - clock.now) / 1000) }];
      }
      store.set(key, [...hits, clock.now]);
      return [{ allowed: true, retry_after_seconds: 0 }];
    },
    // Meniru `hits[1 : cardinality(hits) - 1]`: buang hit terbaru saja.
    core_rate_limit_refund: (args) => {
      const key = args.p_key as string;
      store.set(key, (store.get(key) ?? []).slice(0, -1));
      return null;
    },
  };
}

function setup(handlers: Record<string, RpcHandler>, max = 3, windowMs = 60_000) {
  const fake = createFakeSupabase({}, handlers);
  const limiter = createPostgresAttemptLimiter(fake.db as unknown as SupabaseClient, { scope: "test", max, windowMs });
  return { fake, limiter };
}

describe("createPostgresAttemptLimiter", () => {
  it("memanggil fungsi SQL dengan key ber-scope, batas, dan jendela dalam detik", async () => {
    const clock = { now: 0 };
    const { fake, limiter } = setup(slidingWindowRpc(clock), 3, 90_500);
    await limiter.consume("u1");
    await limiter.refund("u1");
    expect(fake.rpcCalls).toEqual([
      { name: "core_rate_limit_consume", args: { p_key: "test:u1", p_max: 3, p_window_seconds: 91 } },
      { name: "core_rate_limit_refund", args: { p_key: "test:u1" } },
    ]);
  });

  it("memblokir setelah batas dan pulih setelah jendela lewat", async () => {
    const clock = { now: 0 };
    const { limiter } = setup(slidingWindowRpc(clock));
    for (let i = 0; i < 3; i++) expect((await limiter.consume("u")).allowed).toBe(true);
    clock.now = 500;
    expect(await limiter.consume("u")).toEqual({ allowed: false, retryAfterSeconds: 60 });
    expect((await limiter.consume("other")).allowed).toBe(true);
    clock.now = 60_001;
    expect((await limiter.consume("u")).allowed).toBe(true);
    for (let i = 0; i < 2; i++) await limiter.consume("u");
    expect((await limiter.consume("u")).allowed).toBe(false);
  });

  it("refund hanya mengembalikan satu percobaan, tidak mengosongkan hitungan", async () => {
    const clock = { now: 0 };
    const { limiter } = setup(slidingWindowRpc(clock));
    for (let i = 0; i < 2; i++) await limiter.consume("u"); // 2 gagal
    await limiter.consume("u"); // percobaan sah...
    await limiter.refund("u"); // ...dikembalikan
    expect((await limiter.consume("u")).allowed).toBe(true); // gagal ke-3 masih boleh
    expect((await limiter.consume("u")).allowed).toBe(false); // 2 gagal lama tetap terhitung
  });

  // Regresi B9: dua limiter (dua isolate Worker) di atas penyimpanan yang sama berbagi hitungan.
  it("hitungan dibagi antar instance karena disimpan di database", async () => {
    const clock = { now: 0 };
    const store = new Map<string, number[]>();
    const a = setup(slidingWindowRpc(clock, store)).limiter;
    const b = setup(slidingWindowRpc(clock, store)).limiter;
    for (let i = 0; i < 3; i++) await a.consume("u");
    expect((await b.consume("u")).allowed).toBe(false);
  });

  it("error database diteruskan, tidak diloloskan (fail-closed)", async () => {
    const { limiter } = setup({
      core_rate_limit_consume: () => {
        throw new Error("db mati");
      },
      core_rate_limit_refund: () => {
        throw new Error("db mati");
      },
    });
    await expect(limiter.consume("u")).rejects.toMatchObject({ message: "db mati" });
    await expect(limiter.refund("u")).rejects.toMatchObject({ message: "db mati" });
  });

  it("balasan dengan bentuk tak terduga ditolak", async () => {
    const { limiter } = setup({ core_rate_limit_consume: () => [] });
    await expect(limiter.consume("u")).rejects.toThrow(/tidak sesuai/);
    const nullData = setup({ core_rate_limit_consume: () => null }).limiter;
    await expect(nullData.consume("u")).rejects.toThrow(/tidak sesuai/);
  });

  it("menolak konfigurasi dan key yang tidak valid", () => {
    const db = createFakeSupabase().db as unknown as SupabaseClient;
    expect(() => createPostgresAttemptLimiter(db, { scope: "x", max: 0, windowMs: 60_000 })).toThrow();
    expect(() => createPostgresAttemptLimiter(db, { scope: "x", max: 3, windowMs: 10 })).toThrow();
    expect(() => rateLimitKey("x", "")).toThrow();
    expect(() => rateLimitKey("x", "a".repeat(250))).toThrow();
    expect(rateLimitKey("devices:join", "u1")).toBe("devices:join:u1");
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { modules } from "../src/modules";
import { testApp, testEnv } from "./helpers";

let app: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  app = await testApp();
  await app.ready();
});
afterAll(() => app.close());

describe("server", () => {
  it("GET /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("allows API preflight requests from the production site", async () => {
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/v1/community/threads?limit=25",
      headers: {
        origin: "https://peluit.leonxlab.com",
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization,content-type",
      },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://peluit.leonxlab.com");
  });

  it("nama modul unik dan sesuai folder", () => {
    const names = modules.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("bracket");
    expect(names).toContain("vip");
  });

  it("endpoint service yang belum jadi menjawab 501", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/level/internal/play-activity",
      headers: { "x-service-key": testEnv.YOLO_SERVICE_KEY },
      payload: {},
    });
    expect(res.statusCode).toBe(501);
    expect(res.json().error.code).toBe("NOT_IMPLEMENTED");
  });

  it("endpoint login tanpa token menjawab 401", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/accounts/me",
      headers: { origin: "https://peluit.leonxlab.com" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://peluit.leonxlab.com");
  });

  it("endpoint service menolak tanpa x-service-key", async () => {
    const res = await app.inject({ method: "POST", url: "/api/v1/devices/events", payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it("endpoint service memvalidasi payload setelah x-service-key lolos", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/devices/events",
      headers: { "x-service-key": testEnv.YOLO_SERVICE_KEY },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("modul vip tidak punya endpoint", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/vip/status" });
    expect(res.statusCode).toBe(404);
  });
});

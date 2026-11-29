import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createVenuesService } from "./service";

describe("listApproved", () => {
  it("only returns approved venues and their active courts", async () => {
    const fake = createFakeSupabase({
      venues: [
        { id: "v1", owner_id: "o1", name: "Alpha", address: "Jl. Satu", status: "approved" },
        { id: "v2", owner_id: "o2", name: "Beta", address: "Jl. Dua", status: "pending" },
      ],
      venues_geo: [
        { id: "v1", lat: 1, lng: 2 },
        { id: "v2", lat: 3, lng: 4 },
      ],
      courts: [
        {
          id: "c1",
          venue_id: "v1",
          sport: "futsal",
          name: "Court A",
          price_per_hour: 100_000,
          active: true,
        },
        {
          id: "c2",
          venue_id: "v1",
          sport: "futsal",
          name: "Court B",
          price_per_hour: 100_000,
          active: false,
        },
        {
          id: "c3",
          venue_id: "v2",
          sport: "futsal",
          name: "Court C",
          price_per_hour: 100_000,
          active: true,
        },
      ],
    });
    const svc = createVenuesService({ supabase: fake.db } as unknown as AppContext);

    await expect(svc.listApproved()).resolves.toMatchObject([
      {
        id: "v1",
        name: "Alpha",
        address: "Jl. Satu",
        courts: [{ id: "c1", name: "Court A" }],
      },
    ]);
  });
});

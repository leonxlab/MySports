import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createEquipmentService } from "./service";

describe("equipment service", () => {
  it("creates an offer and notifies admins", async () => {
    const fake = createFakeSupabase(
      {
        profiles: [{ id: "owner", display_name: "Pemilik" }],
        user_roles: [{ user_id: "admin", role: "admin" }],
      },
    );
    const service = createEquipmentService({ supabase: fake.db } as unknown as AppContext);

    const result = await service.create("owner", {
      kind: "offer",
      sport: "badminton",
      name: "Raket",
      condition: "Baik",
      quantity: 2,
      period: "Akhir pekan",
      location: "Jakarta Selatan",
      price_per_day: 0,
      deposit: 0,
      description: null,
    });

    expect(result).toMatchObject({
      owner_id: "owner",
      kind: "offer",
      name: "Raket",
      price_per_day: 0,
      owner: { display_name: "Pemilik" },
    });
    expect(fake.tables.notifications).toHaveLength(1);
    expect(fake.tables.notifications?.[0]).toMatchObject({
      user_id: "admin",
      kind: "equipment",
      href: "/equipment",
    });
  });

  it("does not allow a user to request their own equipment", async () => {
    const fake = createFakeSupabase({
      equipment_items: [
        { id: "item", owner_id: "owner", kind: "offer", active: true, name: "Raket" },
      ],
    });
    const service = createEquipmentService({ supabase: fake.db } as unknown as AppContext);

    await expect(
      service.request("owner", "item", { period: "Akhir pekan", quantity: 1 }),
    ).rejects.toMatchObject({ code: "CANNOT_REQUEST_OWN_EQUIPMENT" });
    expect(fake.tables.equipment_requests).toBeUndefined();
  });
});

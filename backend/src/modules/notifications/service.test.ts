import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createNotificationsService } from "./service";

describe("notifications service", () => {
  it("creates notifications for distinct admin recipients", async () => {
    const fake = createFakeSupabase({
      user_roles: [
        { user_id: "admin-1", role: "admin" },
        { user_id: "admin-1", role: "admin" },
        { user_id: "player", role: "user" },
        { user_id: "admin-2", role: "admin" },
      ],
    });
    const service = createNotificationsService({ supabase: fake.db } as unknown as AppContext);

    await service.notifyAdmins({
      kind: "application",
      title: "Pengajuan baru",
      body: "Ada pengajuan.",
      href: "/admin/approvals/roles",
    });

    expect(fake.tables.notifications).toHaveLength(2);
    expect(fake.tables.notifications?.map((row) => row.user_id).sort()).toEqual([
      "admin-1",
      "admin-2",
    ]);
  });

  it("only lets the recipient mark their notification as read", async () => {
    const id = "2c1309ad-f4f1-46f2-a2e4-09837abc14b0";
    const fake = createFakeSupabase({
      notifications: [{ id, user_id: "owner", read_at: null }],
    });
    const service = createNotificationsService({ supabase: fake.db } as unknown as AppContext);

    await expect(service.markRead("someone-else", id)).rejects.toMatchObject({
      code: "NOTIFICATION_NOT_FOUND",
    });
    await expect(service.markRead("owner", id)).resolves.toMatchObject({ id });
  });
});

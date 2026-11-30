import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createAccountsService } from "./service";

describe("profile verification", () => {
  it("submits a request, notifies admins, and awards verified status after approval", async () => {
    const fake = createFakeSupabase(
      {
        profiles: [
          { id: "player", display_name: "Pemain", is_verified: false },
          { id: "admin", display_name: "Admin", is_verified: false },
        ],
        user_roles: [{ user_id: "admin", role: "admin" }],
      },
      {},
      { profile_verification_requests: { status: "pending" } },
    );
    const service = createAccountsService({ supabase: fake.db } as unknown as AppContext);

    const request = await service.submitVerificationRequest("player", {
      note: "Saya merupakan atlet klub lokal sejak beberapa musim terakhir.",
      proof_url: "https://example.com/profile",
    });
    expect(await service.countPendingVerificationRequests()).toBe(1);
    expect(fake.tables.notifications).toHaveLength(1);
    expect(fake.tables.notifications?.[0]).toMatchObject({
      user_id: "admin",
      href: "/admin/approvals/verification",
    });

    await service.reviewVerificationRequest("admin", request.id, { status: "approved" });

    expect(fake.tables.profiles?.find((profile) => profile.id === "player")?.is_verified).toBe(
      true,
    );
    expect(fake.tables.profile_verification_requests?.[0]).toMatchObject({
      status: "approved",
      reviewed_by: "admin",
    });
    expect(await service.countPendingVerificationRequests()).toBe(0);
    expect(fake.tables.notifications).toHaveLength(2);
    expect(fake.tables.notifications?.[1]).toMatchObject({
      user_id: "player",
      href: "/profile",
    });
  });
});

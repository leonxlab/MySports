import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createAdminService } from "./service";

describe("admin overview", () => {
  it("counts pending role and venue applications with open community reports", async () => {
    const fake = createFakeSupabase({
      role_requests: [
        { id: "role-1", status: "pending" },
        { id: "role-2", status: "approved" },
        { id: "role-3", status: "pending" },
      ],
      venues: [
        { id: "venue-1", status: "pending" },
        { id: "venue-2", status: "rejected" },
      ],
      profile_verification_requests: [
        { id: "verification-1", status: "pending" },
        { id: "verification-2", status: "approved" },
      ],
      content_reports: [
        { id: "report-1", status: "open" },
        { id: "report-2", status: "resolved" },
      ],
    });
    const service = createAdminService({ supabase: fake.db } as unknown as AppContext);

    await expect(service.getOverview()).resolves.toEqual({
      pending_role_requests: 2,
      pending_venues: 1,
      pending_verifications: 1,
      open_content_reports: 1,
      open_anti_cheat_flags: 0,
    });
  });
});

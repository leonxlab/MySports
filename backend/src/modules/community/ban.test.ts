import { describe, expect, it } from "vitest";
import type { AppContext } from "../../core/context";
import { createFakeSupabase } from "../../../tests/fakeSupabase";
import { createCommunityService } from "./service";

describe("community bans", () => {
  it("blocks banned users from creating community threads", async () => {
    const fake = createFakeSupabase({
      community_bans: [
        {
          id: "ban-1",
          user_id: "player",
          reason: "Pelanggaran aturan",
          revoked_at: null,
          expires_at: null,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    const service = createCommunityService({ supabase: fake.db } as unknown as AppContext);

    await expect(
      service.createThread("player", {
        sport: "badminton",
        title: "Test",
        body: "Test",
        media: [],
      }),
    ).rejects.toMatchObject({ code: "COMMUNITY_BANNED", status: 403 });
  });

  it("allows posting when the ban has been revoked", async () => {
    const fake = createFakeSupabase({
      community_bans: [
        {
          id: "ban-1",
          user_id: "player",
          reason: "Pelanggaran aturan",
          revoked_at: "2026-01-02T00:00:00.000Z",
          expires_at: null,
        },
      ],
      threads: [],
    });
    const service = createCommunityService({ supabase: fake.db } as unknown as AppContext);

    await expect(
      service.createThread("player", {
        sport: "badminton",
        title: "Test",
        body: "Test",
        media: [],
      }),
    ).resolves.toMatchObject({ author_id: "player", title: "Test" });
  });
});

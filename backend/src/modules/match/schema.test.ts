import { describe, expect, it } from "vitest";
import { settingsOverrideSchema } from "./schema";

describe("match period settings", () => {
  it("accepts a period configuration within the aggregate duration limit", () => {
    expect(
      settingsOverrideSchema.safeParse({ periods: { count: 4, durationMinutes: 10 } }).success,
    ).toBe(true);
  });

  it("rejects zero periods and aggregate duration above four hours", () => {
    expect(
      settingsOverrideSchema.safeParse({ periods: { count: 0, durationMinutes: 10 } }).success,
    ).toBe(false);
    expect(
      settingsOverrideSchema.safeParse({ periods: { count: 4, durationMinutes: 61 } }).success,
    ).toBe(false);
  });
});

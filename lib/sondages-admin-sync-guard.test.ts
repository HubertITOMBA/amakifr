import { describe, expect, it } from "vitest";
import { createSyncActionGuard } from "@/lib/sondages-admin-sync-guard";

describe("createSyncActionGuard", () => {
  it("refuse un second begin avant end", () => {
    const g = createSyncActionGuard();
    expect(g.tryBegin()).toBe(true);
    expect(g.tryBegin()).toBe(false);
    g.end();
    expect(g.tryBegin()).toBe(true);
  });
});

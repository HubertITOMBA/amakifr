import { describe, expect, it } from "vitest";
import {
  formatAdminDateTimeFr,
  hasDistinctLastModification,
} from "@/lib/sondages-reponse-timestamps";

describe("sondages-reponse-timestamps", () => {
  it("pas de ligne modification si identique", () => {
    const t = "2026-12-13T10:00:00.000Z";
    expect(hasDistinctLastModification(t, t)).toBe(false);
  });

  it("modification après soumission", () => {
    expect(
      hasDistinctLastModification(
        "2026-12-13T10:00:00.000Z",
        "2026-12-13T10:05:00.000Z"
      )
    ).toBe(true);
  });

  it("format fr-FR", () => {
    const s = formatAdminDateTimeFr("2026-12-13T14:30:00.000Z");
    expect(s).toMatch(/\d/);
  });
});
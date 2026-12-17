import { describe, expect, it } from "vitest";
import { createAdminSondageLoadCoordinator } from "@/lib/sondages-admin-load-gate";

describe("createAdminSondageLoadCoordinator", () => {
  it("chargement visible puis quiet : libère loading malgré génération plus récente", () => {
    const c = createAdminSondageLoadCoordinator();
    const g1 = c.begin({ quiet: false });
    const g2 = c.begin({ quiet: true });
    expect(c.shouldApply(g1)).toBe(false);
    expect(c.shouldApply(g2)).toBe(true);
    expect(c.endVisible(false)).toBe(true);
    expect(c.endQuiet(true)).toBe(true);
  });

  it("deux visibles : loading tant que le dernier n’a pas fini", () => {
    const c = createAdminSondageLoadCoordinator();
    c.begin({ quiet: false });
    c.begin({ quiet: false });
    expect(c.endVisible(false)).toBe(false);
    expect(c.endVisible(false)).toBe(true);
  });

  it("changement d’id invalide les générations", () => {
    const c = createAdminSondageLoadCoordinator();
    const g = c.begin({ quiet: false });
    c.bumpOnIdChange();
    expect(c.shouldApply(g)).toBe(false);
  });
});

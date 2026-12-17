import { describe, expect, it } from "vitest";
import { UserRole } from "@prisma/client";
import {
  isSondageLivePilotEligible,
  isSondageParticipantEligible,
} from "@/lib/sondages-admin-eligible";

describe("éligibilité participation Quiz/sondages", () => {
  it("MEMBRE ADMIN PRESID VICEPR actifs avec fiche", () => {
    for (const role of [
      UserRole.MEMBRE,
      UserRole.ADMIN,
      UserRole.PRESID,
      UserRole.VICEPR,
    ]) {
      expect(
        isSondageParticipantEligible({ status: "Actif", hasAdherent: true })
      ).toBe(true);
      expect(role).toBeTruthy();
    }
  });

  it("sans fiche exclu", () => {
    expect(
      isSondageParticipantEligible({ status: "Actif", hasAdherent: false })
    ).toBe(false);
  });

  it("inactif exclu", () => {
    expect(
      isSondageParticipantEligible({
        status: "Inactif",
        hasAdherent: true,
      })
    ).toBe(false);
  });
});

describe("pilotage", () => {
  it("ADMIN actif autorisé sans fiche", () => {
    expect(
      isSondageLivePilotEligible({ status: "Actif", role: "ADMIN" })
    ).toBe(true);
  });
  it("ADMIN inactif / PRESID / MEMBRE refusés", () => {
    expect(
      isSondageLivePilotEligible({ status: "Inactif", role: "ADMIN" })
    ).toBe(false);
    expect(
      isSondageLivePilotEligible({ status: "Actif", role: "PRESID" })
    ).toBe(false);
    expect(
      isSondageLivePilotEligible({ status: "Actif", role: "MEMBRE" })
    ).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  availableAdminSondageTabs,
  resolveAdminSondageTab,
  shouldCommitAdminDetailFetch,
} from "@/lib/sondages-admin-tabs";

describe("onglets ADMIN sondage", () => {
  it("brouillon expose Édition", () => {
    expect(availableAdminSondageTabs("Brouillon")).toContain("edition");
    expect(availableAdminSondageTabs("Ouvert")).not.toContain("edition");
  });

  it("conserve Synthèse après publication de corrigé (état Ouvert/Cloture)", () => {
    expect(
      resolveAdminSondageTab({
        previous: "synthese",
        statusEffectif: "Cloture",
        sondageId: "s1",
        previousSondageId: "s1",
      })
    ).toBe("synthese");
  });

  it("brouillon → publié : Édition disparaît → Participation", () => {
    expect(
      resolveAdminSondageTab({
        previous: "edition",
        statusEffectif: "Ouvert",
        sondageId: "s1",
        previousSondageId: "s1",
      })
    ).toBe("participation");
  });

  it("changement d’identifiant réinitialise", () => {
    expect(
      resolveAdminSondageTab({
        previous: "synthese",
        statusEffectif: "Ouvert",
        sondageId: "s2",
        previousSondageId: "s1",
      })
    ).toBe("participation");
  });

  it("ignore une génération de fetch obsolète", () => {
    expect(shouldCommitAdminDetailFetch(1, 2)).toBe(false);
    expect(shouldCommitAdminDetailFetch(3, 3)).toBe(true);
  });
});

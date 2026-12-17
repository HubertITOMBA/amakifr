import { describe, expect, it } from "vitest";
import { formatCollectiveEffectifLabels } from "./sondages-collective-display";

describe("formatCollectiveEffectifLabels — D5", () => {
  it("Cas A — effectif historique indisponible", () => {
    const labels = formatCollectiveEffectifLabels({
      totalReponses: 4,
      totalAdherentsActifs: 0,
      tauxParticipation: 0,
      effectifHistoriqueDisponible: false,
    });
    expect(labels.reponsesLine).toBe("4 réponse(s)");
    expect(labels.effectifLine).toMatch(/Non conservé/);
    expect(labels.tauxLine).toMatch(/Non calculable/);
    expect(labels.tauxLine).not.toMatch(/0 %/);
  });

  it("Cas B — effectif connu et nul", () => {
    const labels = formatCollectiveEffectifLabels({
      totalReponses: 0,
      totalAdherentsActifs: 0,
      tauxParticipation: 0,
      effectifHistoriqueDisponible: true,
    });
    expect(labels.effectifLine).toBe("Effectif à la clôture : 0");
    expect(labels.tauxLine).toMatch(/Non calculable/);
  });

  it("Cas C — effectif connu et positif", () => {
    const labels = formatCollectiveEffectifLabels({
      totalReponses: 3,
      totalAdherentsActifs: 10,
      tauxParticipation: 30,
      effectifHistoriqueDisponible: true,
    });
    expect(labels.effectifLine).toBe("Effectif à la clôture : 10");
    expect(labels.tauxLine).toBe("Taux de participation : 30 %");
  });

  it("Cas D — API sans indicateur (undefined) → Non disponible", () => {
    const labels = formatCollectiveEffectifLabels({
      totalReponses: 2,
      totalAdherentsActifs: 0,
      tauxParticipation: 0,
      // effectifHistoriqueDisponible absent
    });
    expect(labels.effectifLine).toMatch(/Non disponible/);
    expect(labels.effectifLine).not.toMatch(/Non conservé/);
    expect(labels.tauxLine).toMatch(/Non calculable/);
  });

  it("Cas Dbis — null explicite → Non disponible", () => {
    const labels = formatCollectiveEffectifLabels({
      totalReponses: 1,
      totalAdherentsActifs: 5,
      tauxParticipation: 20,
      effectifHistoriqueDisponible: null,
    });
    expect(labels.effectifLine).toMatch(/Non disponible/);
    expect(labels.tauxLine).toMatch(/Non calculable/);
  });
});

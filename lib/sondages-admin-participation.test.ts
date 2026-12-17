import { describe, expect, it } from "vitest";
import {
  applyParticipationFilters,
  computeParticipationTotals,
  formatReponseCount,
  hasActiveParticipationFilters,
  participationEmptyMessage,
  filterParticipantsBySearch,
  filterParticipantsByStatus,
  filterParticipantsByLiveQuestion,
  normalizeParticipationSearch,
} from "@/lib/sondages-admin-participation";

const sample = [
  { adherentId: "1", nomComplet: "Éléonore Martin", aRepondu: true, aReponduQuestionLive: true },
  { adherentId: "2", nomComplet: "Hubert Itomba", aRepondu: false, aReponduQuestionLive: false },
  { adherentId: "3", nomComplet: "Jean Dupont", aRepondu: true, aReponduQuestionLive: false },
];

describe("sondages-admin-participation", () => {
  it("recherche insensible casse et accents", () => {
    expect(normalizeParticipationSearch("Éléonore")).toBe("eleonore");
    expect(filterParticipantsBySearch(sample, "eleonore")).toHaveLength(1);
    expect(filterParticipantsBySearch(sample, "ITOMBA")).toHaveLength(1);
  });

  it("filtres statut global", () => {
    expect(filterParticipantsByStatus(sample, "repondu")).toHaveLength(2);
    expect(filterParticipantsByStatus(sample, "non_repondu")).toHaveLength(1);
  });

  it("filtre question live distinct du quiz complet", () => {
    const live = filterParticipantsByLiveQuestion(
      sample,
      "question_repondu",
      true
    );
    expect(live).toHaveLength(1);
    expect(live[0].adherentId).toBe("1");
  });

  it("compteurs globaux indépendants des filtres d'affichage", () => {
    const filtered = applyParticipationFilters({
      participants: sample,
      search: "",
      statusFilter: "repondu",
      liveFilter: "question_non_repondu",
      liveMode: true,
    });
    expect(filtered).toHaveLength(1);
    expect(sample).toHaveLength(3);
  });

  it("recherche aussi par courriel (casse/accents)", () => {
    const withEmail = [
      { adherentId: "1", nomComplet: "Éléonore Martin", email: "Eleonore.Martin@Exemple.fr", aRepondu: true },
      { adherentId: "2", nomComplet: "Hubert Itomba", email: "h.itomba@exemple.fr", aRepondu: false },
    ];
    expect(filterParticipantsBySearch(withEmail, "ELEONORE.MARTIN@")).toHaveLength(1);
    expect(filterParticipantsBySearch(withEmail, "@exemple.fr")).toHaveLength(2);
  });
});

describe("computeParticipationTotals", () => {
  it("compte les répondants éligibles et arrondit le taux", () => {
    const totals = computeParticipationTotals([
      { aRepondu: true },
      { aRepondu: false },
      { aRepondu: false },
    ]);
    expect(totals).toEqual({
      totalEligibles: 3,
      totalRepondantsEligibles: 1,
      tauxParticipationPct: 33,
    });
  });

  it("un répondant actif seul = 100 %", () => {
    expect(computeParticipationTotals([{ aRepondu: true }]).tauxParticipationPct).toBe(100);
  });

  it("un compte inactif absent de la liste n'entre pas dans le numérateur", () => {
    // 13 éligibles dont 1 répondant ; la réponse d'un inactif n'est pas dans la liste.
    const participants = Array.from({ length: 13 }, (_, i) => ({ aRepondu: i === 0 }));
    const totals = computeParticipationTotals(participants);
    expect(totals.totalEligibles).toBe(13);
    expect(totals.totalRepondantsEligibles).toBe(1);
    expect(totals.tauxParticipationPct).toBe(8);
  });

  it("aucun répondant avec effectif > 0 : 0 % (et non null)", () => {
    const totals = computeParticipationTotals([{ aRepondu: false }, { aRepondu: false }]);
    expect(totals.tauxParticipationPct).toBe(0);
  });

  it("effectif nul : taux null, pas de division par zéro", () => {
    expect(computeParticipationTotals([])).toEqual({
      totalEligibles: 0,
      totalRepondantsEligibles: 0,
      tauxParticipationPct: null,
    });
  });

  it("un adhérent unique n'est compté qu'une fois même avec plusieurs items", () => {
    // Participants déjà dédupliqués : un seul aRepondu par adhérent.
    const totals = computeParticipationTotals([{ aRepondu: true }, { aRepondu: false }]);
    expect(totals.totalRepondantsEligibles).toBe(1);
  });

  it("les totaux ne dépendent pas de la liste filtrée", () => {
    const filtered = applyParticipationFilters({
      participants: sample,
      search: "dupont",
      statusFilter: "all",
      liveFilter: "all",
      liveMode: false,
    });
    expect(filtered).toHaveLength(1);
    expect(computeParticipationTotals(sample).totalEligibles).toBe(3);
    expect(computeParticipationTotals(sample).totalRepondantsEligibles).toBe(2);
  });
});

describe("formatReponseCount", () => {
  it("accorde le pluriel", () => {
    expect(formatReponseCount(0)).toBe("0 réponse");
    expect(formatReponseCount(1)).toBe("1 réponse");
    expect(formatReponseCount(2)).toBe("2 réponses");
    expect(formatReponseCount(13)).toBe("13 réponses");
  });
});

describe("participationEmptyMessage / hasActiveParticipationFilters", () => {
  it("message selon la situation", () => {
    expect(
      participationEmptyMessage({ search: "x", statusFilter: "all" })
    ).toMatch(/recherche/);
    expect(
      participationEmptyMessage({ search: "", statusFilter: "repondu" })
    ).toMatch(/encore répondu/);
    expect(
      participationEmptyMessage({ search: "", statusFilter: "non_repondu" })
    ).toMatch(/Tous les adhérents éligibles ont répondu/);
    expect(
      participationEmptyMessage({ search: "", statusFilter: "all", totalParticipants: 0 })
    ).toMatch(/éligible/);
  });

  it("détecte les filtres non par défaut", () => {
    expect(
      hasActiveParticipationFilters({ search: " ", statusFilter: "all", liveFilter: "all" })
    ).toBe(false);
    expect(
      hasActiveParticipationFilters({ search: "a", statusFilter: "all", liveFilter: "all" })
    ).toBe(true);
    expect(
      hasActiveParticipationFilters({ search: "", statusFilter: "repondu", liveFilter: "all" })
    ).toBe(true);
    expect(
      hasActiveParticipationFilters({ search: "", statusFilter: "all", liveFilter: "question_repondu" })
    ).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  assertCanPilotLiveQuiz,
  buildLivePilotSnapshot,
  formatOpenNextLiveQuestionSuccessMessage,
  liveEtatLabelForTerminatedQuiz,
} from "@/lib/services/sondages/live-pilot";
import { mergeSurveyAnswerItems } from "@/lib/services/sondages/submit-my-survey-answers";
import {
  formatLivePilotOpenQuestionLabel,
  livePilotQuestionPosition,
  sortLivePilotQuestionsByOrdre,
} from "@/lib/sondages-live-pilot-display";
import { isSurveyToComplete } from "@/lib/sondages";
import { ServiceError } from "@/lib/service-error";
import type { AuthContext } from "@/lib/auth-context";

function fakeActor(role: string): AuthContext {
  return {
    userId: `user-${role.toLowerCase()}`,
    role,
    status: "Actif",
    email: `${role.toLowerCase()}@example.test`,
    name: role,
    sessionId: null,
    adminRoles: [],
    adherentId: null,
    channel: "web",
  };
}

describe("buildLivePilotSnapshot", () => {
  it("repère la question ouverte et la suivante", () => {
    const snap = buildLivePilotSnapshot([
      {
        id: "q1",
        ordre: 0,
        libelle: "A",
        liveEtat: "Fermee",
      },
      {
        id: "q2",
        ordre: 1,
        libelle: "B",
        liveEtat: "Ouverte",
      },
      {
        id: "q3",
        ordre: 2,
        libelle: "C",
        liveEtat: "EnAttente",
      },
    ]);
    expect(snap.questionActiveId).toBe("q2");
    expect(snap.questionFocusId).toBe("q2");
    expect(snap.nextQuestionId).toBe("q3");
  });

  it("démarrage : toutes EnAttente → focus null, next = Q1", () => {
    const snap = buildLivePilotSnapshot([
      { id: "q1", ordre: 0, libelle: "A", liveEtat: "EnAttente" },
      { id: "q2", ordre: 1, libelle: "B", liveEtat: "EnAttente" },
      { id: "q3", ordre: 2, libelle: "C", liveEtat: "EnAttente" },
    ]);
    expect(snap.questionActiveId).toBeNull();
    expect(snap.questionFocusId).toBeNull();
    expect(snap.nextQuestionId).toBe("q1");
  });

  it("ne met jamais une EnAttente en focus", () => {
    const snap = buildLivePilotSnapshot([
      { id: "q1", ordre: 0, libelle: "A", liveEtat: "CorrigeRevele" },
      { id: "q2", ordre: 1, libelle: "B", liveEtat: "EnAttente" },
    ]);
    expect(snap.questionFocusId).toBe("q1");
    expect(snap.nextQuestionId).toBe("q2");
  });
});

describe("mergeSurveyAnswerItems", () => {
  it("conserve les réponses des autres questions", () => {
    const merged = mergeSurveyAnswerItems(
      [
        { questionId: "q1", optionId: "o1" },
        { questionId: "q2", optionId: "o2" },
      ],
      [{ questionId: "q2", optionId: "o2b" }],
      new Set(["q2"])
    );
    expect(merged).toEqual([
      { questionId: "q1", optionId: "o1" },
      { questionId: "q2", optionId: "o2b" },
    ]);
  });
});

describe("isSurveyToComplete + En direct", () => {
  it("exclut les quiz En direct du bandeau classique 1.1.1", () => {
    expect(
      isSurveyToComplete({
        estComplet: false,
        modifiable: true,
        modeEnDirect: true,
      })
    ).toBe(false);
    expect(
      isSurveyToComplete({
        estComplet: false,
        modifiable: true,
        modeEnDirect: false,
      })
    ).toBe(true);
  });
});

describe("liveEtatLabelForTerminatedQuiz", () => {
  it("affiche Non diffusée pour EnAttente", () => {
    expect(liveEtatLabelForTerminatedQuiz("EnAttente")).toBe("Non diffusée");
    expect(liveEtatLabelForTerminatedQuiz("Fermee")).toBe("Réponses fermées");
  });
});

describe("WEB-02 formatOpenNextLiveQuestionSuccessMessage", () => {
  it("ordres 0,1,2 → toast Question 1/2/3 (pas ordre+1)", () => {
    const qs = [
      { id: "q1", ordre: 0 },
      { id: "q2", ordre: 1 },
      { id: "q3", ordre: 2 },
    ];
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q1")).toBe(
      "Question 1 ouverte aux réponses"
    );
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q2")).toBe(
      "Question 2 ouverte aux réponses"
    );
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q3")).toBe(
      "Question 3 ouverte aux réponses"
    );
  });

  it("ordres 1,2,3 (seeds) → toast aligné position, pas ordre+1", () => {
    const qs = [
      { id: "q1", ordre: 1 },
      { id: "q2", ordre: 2 },
      { id: "q3", ordre: 3 },
    ];
    // Ancien bug : q1 → « Question 2 » ; attendu « Question 1 »
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q1")).toBe(
      "Question 1 ouverte aux réponses"
    );
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q2")).toBe(
      "Question 2 ouverte aux réponses"
    );
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "q3")).toBe(
      "Question 3 ouverte aux réponses"
    );
  });

  it("ordres non contigus + ouverture intermédiaire", () => {
    const qs = [
      { id: "qa", ordre: 10 },
      { id: "qb", ordre: 20 },
      { id: "qc", ordre: 30 },
    ];
    expect(formatOpenNextLiveQuestionSuccessMessage(qs, "qb")).toBe(
      "Question 2 ouverte aux réponses"
    );
    // Cohérence WEB-01 : même position que le bouton « Ouvrir la question N »
    const sorted = sortLivePilotQuestionsByOrdre(qs);
    const pos = livePilotQuestionPosition(sorted, "qb");
    expect(pos).toBe(2);
    expect(formatLivePilotOpenQuestionLabel(pos)).toBe("Ouvrir la question 2");
  });

  it("id inconnu → message générique sans numéro faux", () => {
    expect(
      formatOpenNextLiveQuestionSuccessMessage(
        [{ id: "q1", ordre: 1 }],
        "missing"
      )
    ).toBe("Question ouverte aux réponses");
  });
});

describe("assertCanPilotLiveQuiz — ADMIN exclusivement", () => {
  it("autorise ADMIN", () => {
    expect(() => assertCanPilotLiveQuiz(fakeActor("ADMIN"))).not.toThrow();
  });

  it("refuse PRESID, VICEPR, MEMBRE et null", () => {
    for (const role of ["PRESID", "VICEPR", "MEMBRE", "SECRET"]) {
      expect(() => assertCanPilotLiveQuiz(fakeActor(role))).toThrow(ServiceError);
      try {
        assertCanPilotLiveQuiz(fakeActor(role));
      } catch (e) {
        expect(e).toMatchObject({ code: "FORBIDDEN" });
      }
    }
    expect(() => assertCanPilotLiveQuiz(null)).toThrow(ServiceError);
  });

  it("refuse ADMIN inactif (session)", () => {
    const inactive = fakeActor("ADMIN");
    inactive.status = "Inactif";
    expect(() => assertCanPilotLiveQuiz(inactive)).toThrow(ServiceError);
  });
});

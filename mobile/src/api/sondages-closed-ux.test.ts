import { describe, expect, it } from "vitest";
import {
  classifyClosedParticipation,
  closedParticipationMessage,
  closedQuestionVerdictLabel,
  collectiveAccessState,
  countAnsweredQuestions,
  shouldShowStandaloneSansReponse,
  surveyContentKindLabel,
} from "./sondages-closed-ux";

describe("sondages-closed-ux", () => {
  it("C-T01 participation complète", () => {
    const questions = [
      { reponses: ["A"] },
      { reponses: ["B"] },
      { reponses: ["C"] },
    ];
    expect(
      classifyClosedParticipation({ aRepondu: true, questions })
    ).toBe("complete");
    expect(
      closedParticipationMessage({
        kind: "Quiz",
        aRepondu: true,
        questions,
      })
    ).toBe("Merci pour vos réponses.");
  });

  it("C-T02 participation partielle + pluriel", () => {
    const questions = [
      { reponses: ["A"] },
      { reponses: ["B"] },
      { reponses: [] },
    ];
    expect(
      classifyClosedParticipation({ aRepondu: true, questions })
    ).toBe("partial");
    expect(
      closedParticipationMessage({
        kind: "Quiz",
        aRepondu: true,
        questions,
      })
    ).toBe("Merci. Vous avez répondu à 2 questions sur 3.");
    expect(
      closedParticipationMessage({
        kind: "Quiz",
        aRepondu: true,
        questions: [{ reponses: ["A"] }, { reponses: [] }],
      })
    ).toBe("Merci. Vous avez répondu à 1 question sur 2.");
  });

  it("C-T03 participation absente", () => {
    expect(
      closedParticipationMessage({
        kind: "Quiz",
        aRepondu: false,
        questions: [],
      })
    ).toBe("Ce Quiz est terminé. Vous n'avez pas répondu.");
    expect(
      closedParticipationMessage({
        kind: "Sondage",
        kindLabel: "Sondage",
        aRepondu: false,
        questions: [{ reponses: [] }],
      })
    ).toMatch(/Sondage.*pas répondu/);
  });

  it("ne compte pas double une question", () => {
    expect(
      countAnsweredQuestions([{ reponses: ["A", "extra"] }, { reponses: [] }])
    ).toEqual({ answered: 1, total: 2 });
  });

  it("C-T11 Sans réponse ≠ incorrecte", () => {
    expect(
      closedQuestionVerdictLabel({ hasAnswer: false, estCorrecte: false })
    ).toBe("Sans réponse");
    expect(
      closedQuestionVerdictLabel({ hasAnswer: true, estCorrecte: false })
    ).toBe("Réponse incorrecte");
    expect(
      closedQuestionVerdictLabel({ hasAnswer: true, estCorrecte: true })
    ).toBe("Bonne réponse");
  });

  it("A54-07 une seule mention Sans réponse (standalone XOR verdict corrigé)", () => {
    expect(
      shouldShowStandaloneSansReponse({ hasAnswer: false, corrigePublie: false })
    ).toBe(true);
    expect(
      shouldShowStandaloneSansReponse({ hasAnswer: false, corrigePublie: true })
    ).toBe(false);
    expect(
      shouldShowStandaloneSansReponse({ hasAnswer: true, corrigePublie: true })
    ).toBe(false);
    // Avec corrigé publié et sans réponse : un seul libellé via le verdict
    expect(
      closedQuestionVerdictLabel({ hasAnswer: false, estCorrecte: false })
    ).toBe("Sans réponse");
    expect(
      shouldShowStandaloneSansReponse({ hasAnswer: false, corrigePublie: true })
    ).toBe(false);
  });

  it("C-T05 terminologie", () => {
    expect(surveyContentKindLabel("Quiz")).toBe("Quiz");
    expect(surveyContentKindLabel("Sondage")).toBe("Sondage");
  });

  it("C-T06 accès collectifs", () => {
    expect(collectiveAccessState(true).enabled).toBe(true);
    expect(collectiveAccessState(false).hint).toMatch(/Pas encore publiés/);
  });

  it("4C-bis Lot B : retrait collectifs désactive l’accès (indépendant du corrigé)", () => {
    const published = collectiveAccessState(true);
    const withdrawn = collectiveAccessState(false);
    expect(published.enabled).toBe(true);
    expect(published.hint).toBeNull();
    expect(withdrawn.enabled).toBe(false);
    expect(withdrawn.hint).toBe("Pas encore publiés");
  });
});

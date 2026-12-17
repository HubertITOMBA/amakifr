import { describe, expect, it } from "vitest";
import {
  buildMySurveyLiveDto,
  computeLiveQuestionPosition,
} from "@/lib/services/sondages/get-my-surveys";

type Q = Parameters<typeof buildMySurveyLiveDto>[0][number];

function q(
  partial: Partial<Q> & Pick<Q, "id" | "ordre" | "liveEtat">
): Q {
  return {
    libelle: partial.libelle ?? `Q${partial.ordre}`,
    explication: partial.explication ?? null,
    options: partial.options ?? [
      { id: `${partial.id}-a`, ordre: 0, libelle: "A", estCorrecte: true },
      { id: `${partial.id}-b`, ordre: 1, libelle: "B", estCorrecte: false },
    ],
    ...partial,
  };
}

describe("buildMySurveyLiveDto (production)", () => {
  it("avant première question → attente", () => {
    const live = buildMySurveyLiveDto(
      [
        q({ id: "q1", ordre: 0, liveEtat: "EnAttente" }),
        q({ id: "q2", ordre: 1, liveEtat: "EnAttente" }),
      ],
      []
    );
    expect(live.phase).toBe("attente");
    expect(live.question).toBeNull();
    expect(live.diffusionTerminee).toBe(false);
    expect(live.questionsTotal).toBe(2);
    expect(live.questionPosition).toBeUndefined();
  });

  it("question intermédiaire ouverte → position réelle", () => {
    const live = buildMySurveyLiveDto(
      [
        q({ id: "q1", ordre: 0, liveEtat: "CorrigeRevele" }),
        q({ id: "q2", ordre: 1, liveEtat: "Ouverte" }),
        q({ id: "q3", ordre: 2, liveEtat: "EnAttente" }),
      ],
      [{ questionId: "q2", optionId: "q2-a" }]
    );
    expect(live.phase).toBe("question_ouverte");
    expect(live.question?.id).toBe("q2");
    expect(live.questionPosition).toBe(2);
    expect(live.questionsTotal).toBe(3);
    expect(live.diffusionTerminee).toBe(false);
    // Pas de fuite Q3
    expect(JSON.stringify(live)).not.toContain("q3");
    expect(live.question?.options.every((o) => o.id.startsWith("q2"))).toBe(
      true
    );
  });

  it("dernière révélée → diffusionTerminee", () => {
    const live = buildMySurveyLiveDto(
      [
        q({ id: "q1", ordre: 0, liveEtat: "CorrigeRevele" }),
        q({ id: "q2", ordre: 1, liveEtat: "CorrigeRevele" }),
      ],
      []
    );
    expect(live.phase).toBe("corrige_question");
    expect(live.diffusionTerminee).toBe(true);
    expect(live.questionPosition).toBe(2);
    expect(live.message).toMatch(/pas encore clôturé/i);
  });

  it("quiz sans question", () => {
    const live = buildMySurveyLiveDto([], []);
    expect(live.diffusionTerminee).toBe(false);
    expect(live.questionsTotal).toBe(0);
    expect(live.question).toBeNull();
  });

  it("ajout question avant clôture → diffusionTerminee false", () => {
    const avant = buildMySurveyLiveDto(
      [
        q({ id: "q1", ordre: 0, liveEtat: "CorrigeRevele" }),
        q({ id: "q2", ordre: 1, liveEtat: "CorrigeRevele" }),
      ],
      []
    );
    expect(avant.diffusionTerminee).toBe(true);
    const apres = buildMySurveyLiveDto(
      [
        q({ id: "q1", ordre: 0, liveEtat: "CorrigeRevele" }),
        q({ id: "q2", ordre: 1, liveEtat: "CorrigeRevele" }),
        q({ id: "q3", ordre: 2, liveEtat: "EnAttente" }),
      ],
      []
    );
    expect(apres.diffusionTerminee).toBe(false);
    expect(apres.questionsTotal).toBe(3);
  });

  it("ordres discontinus → position ≠ ordre+1", () => {
    const questions = [
      q({ id: "q1", ordre: 0, liveEtat: "CorrigeRevele" }),
      q({ id: "q2", ordre: 5, liveEtat: "Ouverte" }),
      q({ id: "q3", ordre: 9, liveEtat: "EnAttente" }),
    ];
    const live = buildMySurveyLiveDto(questions, []);
    expect(live.question?.ordre).toBe(5);
    expect(live.questionPosition).toBe(2);
    expect(computeLiveQuestionPosition(questions, "q2")).toBe(2);
    expect(live.questionPosition).not.toBe(live.question!.ordre + 1);
  });

  it("corrigé non révélé → pas de bonneReponse / explication", () => {
    const live = buildMySurveyLiveDto(
      [
        q({
          id: "q1",
          ordre: 0,
          liveEtat: "Ouverte",
          explication: "SECRET",
          options: [
            {
              id: "q1-a",
              ordre: 0,
              libelle: "A",
              estCorrecte: true,
            },
          ],
        }),
      ],
      []
    );
    expect(live.question?.bonneReponse).toBeUndefined();
    expect(live.question?.explication).toBeUndefined();
    expect(live.question?.estCorrecte).toBeUndefined();
  });

  it("focus Fermee → pas de révélation corrigé", () => {
    const live = buildMySurveyLiveDto(
      [
        q({
          id: "q1",
          ordre: 0,
          liveEtat: "Fermee",
          explication: "SECRET",
        }),
      ],
      []
    );
    expect(live.phase).toBe("question_fermee");
    expect(live.question?.explication).toBeUndefined();
  });
});

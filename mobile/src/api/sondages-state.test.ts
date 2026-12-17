import { describe, expect, it } from "vitest";
import {
  filterSurveysToAnswer,
  countSurveysToAnswer,
  formatSurveyProgress,
  shouldShowHomeSurveyCta,
  sondageErrorMessage,
  classifySurveySubmitOutcome,
} from "./sondages-state";

describe("sondages-state", () => {
  it("progression libellé", () => {
    expect(formatSurveyProgress(3, 5)).toMatch(/3/);
    expect(formatSurveyProgress(3, 5)).toMatch(/5/);
  });

  it("filtre à répondre", () => {
    const list = filterSurveysToAnswer([
      { estComplet: false, modifiable: true, id: "a" },
      { estComplet: true, modifiable: true, id: "b" },
      { estComplet: false, modifiable: false, id: "c" },
    ]);
    expect(list.map((x) => x.id)).toEqual(["a"]);
  });

  it("compteur exact multi-sondages + finalisé = 0", () => {
    expect(
      countSurveysToAnswer([
        { estComplet: false, modifiable: true },
        { estComplet: false, modifiable: true },
      ])
    ).toBe(2);
    expect(
      countSurveysToAnswer([{ estComplet: true, modifiable: true }])
    ).toBe(0);
  });

  it("erreur clôture (load)", () => {
    expect(
      sondageErrorMessage({
        status: 403,
        code: "FORBIDDEN",
        message: "Ce sondage est maintenant clôturé.",
      })
    ).toMatch(/clôturé/i);
  });

  it("submit 5xx → uncertain (pas échec persist confirmé)", () => {
    expect(
      classifySurveySubmitOutcome({
        status: 500,
        code: "INTERNAL_ERROR",
      })
    ).toBe("uncertain");
    const msg = sondageErrorMessage(
      {
        status: 500,
        code: "INTERNAL_ERROR",
        message: "Erreur interne du serveur",
      },
      "submit"
    );
    expect(msg).toMatch(/pas pu confirmer|Actualisez/i);
    expect(msg).not.toMatch(/charger les sondages/i);
  });

  it("submit réseau → uncertain", () => {
    expect(
      classifySurveySubmitOutcome({ status: 0, code: "NETWORK_ERROR" })
    ).toBe("uncertain");
    expect(
      sondageErrorMessage(
        { status: 0, code: "NETWORK_ERROR", message: "x" },
        "submit"
      )
    ).toMatch(/pas pu confirmer|Actualisez/i);
  });

  it("submit timeout → uncertain (REQUEST_TIMEOUT)", () => {
    expect(
      classifySurveySubmitOutcome({ status: 0, code: "REQUEST_TIMEOUT" })
    ).toBe("uncertain");
  });

  it("submit 403 → business_rejected", () => {
    expect(
      classifySurveySubmitOutcome({ status: 403, code: "FORBIDDEN" })
    ).toBe("business_rejected");
    expect(
      sondageErrorMessage(
        {
          status: 403,
          code: "FORBIDDEN",
          message: "Cette question n’accepte plus de réponses.",
        },
        "submit"
      )
    ).toMatch(/n’accepte plus/i);
  });

  it("succès classifié saved ; reload_after_submit message dédié", () => {
    expect(classifySurveySubmitOutcome(null)).toBe("saved");
    expect(
      sondageErrorMessage(
        { status: 500, code: "INTERNAL_ERROR", message: "x" },
        "reload_after_submit"
      )
    ).toMatch(/enregistrée/i);
  });

  it("CTA accueil visible si count 1", () => {
    expect(shouldShowHomeSurveyCta(1)).toBe(true);
  });

  it("CTA accueil absent si count 0 (finalisé / aucun)", () => {
    expect(shouldShowHomeSurveyCta(0)).toBe(false);
  });

  it("CTA accueil absent si sondage clôturé (summary 0)", () => {
    expect(
      countSurveysToAnswer([{ estComplet: false, modifiable: false }])
    ).toBe(0);
    expect(shouldShowHomeSurveyCta(0)).toBe(false);
  });

  it("plusieurs sondages dont un seul incomplet → CTA count 1", () => {
    const count = countSurveysToAnswer([
      { estComplet: false, modifiable: true },
      { estComplet: true, modifiable: true },
      { estComplet: false, modifiable: false },
    ]);
    expect(count).toBe(1);
    expect(shouldShowHomeSurveyCta(count)).toBe(true);
  });

  it("finalisation dernier sondage → CTA disparaît", () => {
    expect(shouldShowHomeSurveyCta(1)).toBe(true);
    expect(shouldShowHomeSurveyCta(0)).toBe(false);
  });
});

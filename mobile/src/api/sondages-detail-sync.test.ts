import { describe, expect, it } from "vitest";
import {
  createLoadingGate,
  decideCollectiveFailure,
  decideCollectiveSuccess,
  publicationVisibilitySnapshot,
  shouldCommitLoadError,
  shouldCommitSurveyDetail,
} from "@/api/sondages-detail-sync";

describe("sondages-detail-sync — publications", () => {
  const baseSuccess = {
    responseGeneration: 2,
    currentGeneration: 2,
    responseSurveyId: "s1",
    currentSurveyId: "s1",
    currentResultatsPublies: true,
    results: { questions: [{ id: "q1" }] },
    screenAlive: true,
  };

  it("applique les collectifs si génération et droits encore valides", () => {
    expect(decideCollectiveSuccess(baseSuccess)).toEqual({
      action: "set",
      results: baseSuccess.results,
    });
  });

  it("ignore une récupération collective obsolète après retrait", () => {
    expect(
      decideCollectiveSuccess({
        ...baseSuccess,
        responseGeneration: 1,
        currentGeneration: 3,
      })
    ).toEqual({ action: "noop" });
  });

  it("purge si la génération est courante mais les droits ont été retirés", () => {
    expect(
      decideCollectiveSuccess({
        ...baseSuccess,
        currentResultatsPublies: false,
      })
    ).toEqual({ action: "clear" });
  });

  it("ignore un échec collectif obsolète (ne purges pas un succès récent)", () => {
    expect(
      decideCollectiveFailure({
        responseGeneration: 1,
        currentGeneration: 4,
        responseSurveyId: "s1",
        currentSurveyId: "s1",
        currentResultatsPublies: true,
        screenAlive: true,
      })
    ).toEqual({ action: "noop" });
  });

  it("ne purge pas sur échec si les collectifs sont encore publiés", () => {
    expect(
      decideCollectiveFailure({
        responseGeneration: 4,
        currentGeneration: 4,
        responseSurveyId: "s1",
        currentSurveyId: "s1",
        currentResultatsPublies: true,
        screenAlive: true,
      })
    ).toEqual({ action: "noop" });
  });

  it("ignore après changement de questionnaire", () => {
    expect(
      decideCollectiveSuccess({
        ...baseSuccess,
        currentSurveyId: "s2",
      })
    ).toEqual({ action: "noop" });
  });

  it("ignore si l’écran est démonté", () => {
    expect(
      decideCollectiveSuccess({ ...baseSuccess, screenAlive: false })
    ).toEqual({ action: "noop" });
  });

  it("quatre combinaisons de publications", () => {
    const cases = [
      { corrigePublie: false, resultatsCollectifsPublies: false },
      { corrigePublie: true, resultatsCollectifsPublies: false },
      { corrigePublie: false, resultatsCollectifsPublies: true },
      { corrigePublie: true, resultatsCollectifsPublies: true },
    ];
    const snaps = cases.map((c) =>
      publicationVisibilitySnapshot({ id: "s1", ...c })
    );
    expect(snaps.map((s) => [s.corrigeVisible, s.collectifsVisibles])).toEqual([
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]);
    expect(snaps.map((s) => s.shouldClearCollective)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("4C-bis Lot B : transitions retrait corrigé / collectifs restent indépendantes", () => {
    const both = publicationVisibilitySnapshot({
      id: "s1",
      corrigePublie: true,
      resultatsCollectifsPublies: true,
    });
    const afterCorrigeWithdraw = publicationVisibilitySnapshot({
      id: "s1",
      corrigePublie: false,
      resultatsCollectifsPublies: true,
    });
    const afterCollectiveWithdraw = publicationVisibilitySnapshot({
      id: "s1",
      corrigePublie: true,
      resultatsCollectifsPublies: false,
    });
    expect(both).toEqual({
      corrigeVisible: true,
      collectifsVisibles: true,
      shouldClearCollective: false,
    });
    expect(afterCorrigeWithdraw.corrigeVisible).toBe(false);
    expect(afterCorrigeWithdraw.collectifsVisibles).toBe(true);
    expect(afterCorrigeWithdraw.shouldClearCollective).toBe(false);
    expect(afterCollectiveWithdraw.corrigeVisible).toBe(true);
    expect(afterCollectiveWithdraw.collectifsVisibles).toBe(false);
    expect(afterCollectiveWithdraw.shouldClearCollective).toBe(true);
  });

  it("D6 : GET collectifs obsolète après retrait → clear", () => {
    expect(
      decideCollectiveSuccess({
        responseGeneration: 5,
        currentGeneration: 5,
        responseSurveyId: "s1",
        currentSurveyId: "s1",
        currentResultatsPublies: false,
        results: { questions: [] },
        screenAlive: true,
      })
    ).toEqual({ action: "clear" });
  });

  it("D6 : erreur ancienne après actualisation réussie → noop", () => {
    expect(
      decideCollectiveFailure({
        responseGeneration: 2,
        currentGeneration: 9,
        responseSurveyId: "s1",
        currentSurveyId: "s1",
        currentResultatsPublies: true,
        screenAlive: true,
      })
    ).toEqual({ action: "noop" });
  });

  it("D6 : démontage pendant chargement → noop", () => {
    expect(
      shouldCommitSurveyDetail({
        responseGeneration: 1,
        currentGeneration: 1,
        responseSurveyId: "s1",
        expectedSurveyId: "s1",
        screenAlive: false,
      })
    ).toBe(false);
  });

  it("D6 : changement de Quiz pendant requête → noop", () => {
    expect(
      shouldCommitSurveyDetail({
        responseGeneration: 3,
        currentGeneration: 3,
        responseSurveyId: "s-old",
        expectedSurveyId: "s-new",
        screenAlive: true,
      })
    ).toBe(false);
  });
});

describe("sondages-detail-sync — chargements", () => {
  it("loading gate : poll concurrent ne bloque pas la libération", () => {
    const gate = createLoadingGate();
    gate.begin();
    gate.begin();
    expect(gate.end()).toBe(false);
    expect(gate.pending()).toBe(1);
    expect(gate.end()).toBe(true);
    expect(gate.pending()).toBe(0);
  });

  it("erreur obsolète non applicable", () => {
    expect(shouldCommitLoadError(1, 2)).toBe(false);
    expect(shouldCommitLoadError(2, 2)).toBe(true);
  });

  it("commit détail exige génération + id + alive", () => {
    expect(
      shouldCommitSurveyDetail({
        responseGeneration: 1,
        currentGeneration: 1,
        responseSurveyId: "s1",
        expectedSurveyId: "s1",
        screenAlive: true,
      })
    ).toBe(true);
    expect(
      shouldCommitSurveyDetail({
        responseGeneration: 1,
        currentGeneration: 2,
        responseSurveyId: "s1",
        expectedSurveyId: "s1",
        screenAlive: true,
      })
    ).toBe(false);
  });
});

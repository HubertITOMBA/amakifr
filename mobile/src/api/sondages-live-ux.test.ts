import { describe, expect, it, beforeEach } from "vitest";
import {
  canSubmitLiveAnswer,
  canWriteLiveReconcile,
  classifyLiveSubmitAftermath,
  clearLiveSelectionMap,
  createLiveSubmitOpId,
  effectiveConfirmedOptionId,
  formatLiveQuestionProgress,
  isLiveSelectionDirty,
  liveStatusMessage,
  liveSubmitLabel,
  nextLiveScrollRequest,
  purgeUnconfirmedLiveSelection,
  resetLiveSubmitOpSeqForTests,
  resolveReconcileAfterDetail,
  shouldExecuteLiveScroll,
  shouldPurgeLocalLiveSelection,
  shouldReleaseSavingLock,
  shouldScrollToNewLiveQuestion,
  validateLiveSubmitBeforePost,
  type LiveReconcileState,
  type LiveSubmitOpContext,
} from "./sondages-live-ux";

const idle: LiveReconcileState = { kind: "idle" };

beforeEach(() => {
  resetLiveSubmitOpSeqForTests();
});

describe("dirty-check / labels (4B)", () => {
  it("B-T01/02/03/04", () => {
    expect(isLiveSelectionDirty("a", null)).toBe(true);
    expect(isLiveSelectionDirty("a", "a")).toBe(false);
    expect(isLiveSelectionDirty("b", "a")).toBe(true);
    expect(liveSubmitLabel(true, false)).toBe("Modifier ma réponse");
  });

  it("B1 effectiveConfirmed après reload_failed", () => {
    const confirmed = effectiveConfirmedOptionId({
      monOptionId: "a",
      questionId: "q1",
      reconcile: {
        kind: "reload_failed",
        questionId: "q1",
        optionId: "b",
        opId: "op1",
      },
    });
    expect(confirmed).toBe("b");
    expect(
      canSubmitLiveAnswer({
        ouverte: true,
        saving: false,
        selectedId: "b",
        monOptionId: confirmed,
        reconcile: {
          kind: "reload_failed",
          questionId: "q1",
          optionId: "b",
          opId: "op1",
        },
      })
    ).toBe(false);
  });

  it("B2 validateLiveSubmitBeforePost not_dirty", () => {
    const r = validateLiveSubmitBeforePost({
      surveyId: "s1",
      detailSurveyId: "s1",
      phase: "question_ouverte",
      questionId: "q1",
      expectedQuestionId: "q1",
      optionId: "a",
      optionIds: ["a", "b"],
      monOptionId: "a",
      reconcile: idle,
      saving: false,
    });
    expect(r.ok).toBe(false);
  });

  it("B1 monOptionId à jour depuis detailRef (simulé)", () => {
    const r = validateLiveSubmitBeforePost({
      surveyId: "s1",
      detailSurveyId: "s1",
      phase: "question_ouverte",
      questionId: "q1",
      expectedQuestionId: "q1",
      optionId: "a",
      optionIds: ["a", "b"],
      monOptionId: "b", // confirmée changée depuis le rendu
      reconcile: idle,
      saving: false,
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.optionId).toBe("a");
  });
});

describe("purge", () => {
  it("B3 purge dirty", () => {
    const { next, changed } = purgeUnconfirmedLiveSelection(
      { q1: "b" },
      "q1",
      "a"
    );
    expect(changed).toBe(true);
    expect(next.q1).toBe("a");
  });

  it("clôture → clear map", () => {
    expect(clearLiveSelectionMap({ q1: "a" }).next).toEqual({});
  });

  it("shouldPurge phases", () => {
    expect(shouldPurgeLocalLiveSelection("question_fermee")).toBe(true);
    expect(shouldPurgeLocalLiveSelection("question_ouverte")).toBe(false);
  });
});

describe("A — aftermath / locks", () => {
  function ctx(over: Partial<LiveSubmitOpContext> = {}): LiveSubmitOpContext {
    return {
      opId: "op1",
      surveyId: "s1",
      questionId: "q1",
      optionId: "a",
      screenGeneration: 1,
      ...over,
    };
  }

  it("A1 POST q1 après affichage q2 → discard_ui", () => {
    expect(
      classifyLiveSubmitAftermath({
        ctx: ctx(),
        screenAlive: true,
        currentSurveyId: "s1",
        currentQuestionId: "q2",
        currentPhase: "question_ouverte",
        currentScreenGeneration: 2,
      })
    ).toBe("discard_ui");
  });

  it("A2/A3 discard_ui empêche reconcile / erreur UI", () => {
    const aftermath = "discard_ui" as const;
    expect(
      canWriteLiveReconcile(
        {
          kind: "uncertain",
          questionId: "q1",
          optionId: "a",
          opId: "op1",
        },
        idle,
        aftermath
      )
    ).toBe(false);
  });

  it("A4 finally n’appartient plus au verrou", () => {
    expect(
      shouldReleaseSavingLock({ opId: "op1", activeSavingOpId: "op2" })
    ).toBe(false);
    expect(
      shouldReleaseSavingLock({ opId: "op2", activeSavingOpId: "op2" })
    ).toBe(true);
  });

  it("A5 changement de Quiz", () => {
    expect(
      classifyLiveSubmitAftermath({
        ctx: ctx(),
        screenAlive: true,
        currentSurveyId: "s2",
        currentQuestionId: "q1",
        currentPhase: "question_ouverte",
        currentScreenGeneration: 1,
      })
    ).toBe("discard_ui");
  });

  it("A6 démontage", () => {
    expect(
      classifyLiveSubmitAftermath({
        ctx: ctx(),
        screenAlive: false,
        currentSurveyId: "s1",
        currentQuestionId: "q1",
        currentPhase: "question_ouverte",
        currentScreenGeneration: 1,
      })
    ).toBe("discard_ui");
  });

  it("A7 fermeture même question", () => {
    expect(
      classifyLiveSubmitAftermath({
        ctx: ctx(),
        screenAlive: true,
        currentSurveyId: "s1",
        currentQuestionId: "q1",
        currentPhase: "question_fermee",
        currentScreenGeneration: 1,
      })
    ).toBe("apply_same_question_closed");
    expect(
      canWriteLiveReconcile(
        {
          kind: "reload_failed",
          questionId: "q1",
          optionId: "a",
          opId: "op1",
        },
        idle,
        "apply_same_question_closed"
      )
    ).toBe(false);
    expect(
      canWriteLiveReconcile({ kind: "idle" }, idle, "apply_same_question_closed")
    ).toBe(true);
  });

  it("A8 GET obsolète : ne pas écraser verrou autre op", () => {
    expect(
      canWriteLiveReconcile(
        {
          kind: "awaiting_reload",
          questionId: "q1",
          optionId: "a",
          opId: "op1",
        },
        {
          kind: "uncertain",
          questionId: "q2",
          optionId: "x",
          opId: "op2",
        },
        "apply_full"
      )
    ).toBe(false);
  });

  it("B5 uncertain + GET ancienne → reste uncertain", () => {
    expect(
      resolveReconcileAfterDetail({
        reconcile: {
          kind: "uncertain",
          questionId: "q1",
          optionId: "b",
          opId: "op1",
        },
        questionId: "q1",
        monOptionId: "a",
        phase: "question_ouverte",
      }).kind
    ).toBe("uncertain");
  });

  it("B4 reload_failed si GET sans confirmation", () => {
    expect(
      resolveReconcileAfterDetail({
        reconcile: {
          kind: "awaiting_reload",
          questionId: "q1",
          optionId: "b",
          opId: "op1",
        },
        questionId: "q1",
        monOptionId: "a",
        phase: "question_ouverte",
      }).kind
    ).toBe("reload_failed");
  });
});

describe("C — scroll", () => {
  it("C1/C4 shouldScroll seulement nouvel id", () => {
    expect(shouldScrollToNewLiveQuestion("q1", "q2")).toBe(true);
    expect(shouldScrollToNewLiveQuestion("q1", "q1")).toBe(false);
  });

  it("C2 deux changements rapides : seul dernier token", () => {
    const a = nextLiveScrollRequest({
      prevToken: 0,
      surveyId: "s1",
      questionId: "q1",
    });
    const b = nextLiveScrollRequest({
      prevToken: a.token,
      surveyId: "s1",
      questionId: "q2",
    });
    expect(
      shouldExecuteLiveScroll({
        request: a.request,
        latestToken: b.token,
        screenAlive: true,
        currentSurveyId: "s1",
        currentQuestionId: "q2",
      })
    ).toBe(false);
    expect(
      shouldExecuteLiveScroll({
        request: b.request,
        latestToken: b.token,
        screenAlive: true,
        currentSurveyId: "s1",
        currentQuestionId: "q2",
      })
    ).toBe(true);
  });

  it("C3 démontage avant callback", () => {
    const { request, token } = nextLiveScrollRequest({
      prevToken: 0,
      surveyId: "s1",
      questionId: "q1",
    });
    expect(
      shouldExecuteLiveScroll({
        request,
        latestToken: token,
        screenAlive: false,
        currentSurveyId: "s1",
        currentQuestionId: "q1",
      })
    ).toBe(false);
  });
});

describe("progression", () => {
  it("position réelle prioritaire", () => {
    expect(
      formatLiveQuestionProgress({
        ordre: 5,
        questionPosition: 2,
        questionsTotal: 3,
      })
    ).toBe("Question 2 sur 3");
  });

  it("sans position : repli ordre, T si cohérent", () => {
    expect(
      formatLiveQuestionProgress({ ordre: 0, questionsTotal: 3 })
    ).toBe("Question 1 sur 3");
  });

  it("champs absents / incohérents", () => {
    expect(formatLiveQuestionProgress({})).toBeNull();
    expect(
      formatLiveQuestionProgress({
        questionPosition: 5,
        questionsTotal: 3,
      })
    ).toBe("Question 5");
  });
});

describe("messages", () => {
  it("diffusion terminée + pas conclusion", () => {
    expect(
      liveStatusMessage({
        phase: "corrige_question",
        monOptionId: null,
        dirty: false,
        reconcile: idle,
        diffusionTerminee: true,
      })
    ).toMatch(/pas encore clôturé/);
  });
});

describe("op id", () => {
  it("createLiveSubmitOpId unique", () => {
    expect(createLiveSubmitOpId("x")).toBe("x");
    expect(createLiveSubmitOpId()).not.toBe(createLiveSubmitOpId());
  });
});

/**
 * Helpers purs — ergonomie Quiz En direct (phases 4B / 4B-bis).
 * Aucune I/O ; testables sans serveur ni base.
 */

/** État de réconciliation post-soumission live. */
export type LiveReconcileState =
  | { kind: "idle" }
  | {
      kind: "awaiting_reload";
      questionId: string;
      optionId: string;
      opId: string;
    }
  | {
      kind: "reload_failed";
      questionId: string;
      optionId: string;
      opId: string;
    }
  | {
      kind: "uncertain";
      questionId: string;
      optionId: string | null;
      opId: string;
    };

/** Contexte capturé au démarrage d’un POST live. */
export type LiveSubmitOpContext = {
  opId: string;
  surveyId: string;
  questionId: string;
  optionId: string;
  screenGeneration: number;
};

let liveSubmitOpSeq = 0;

/**
 * Identifiant d’opération déterministe (tests) / unique (runtime).
 *
 * @param forced - Valeur forcée pour tests
 */
export function createLiveSubmitOpId(forced?: string): string {
  if (forced != null) return forced;
  liveSubmitOpSeq += 1;
  return `live-op-${liveSubmitOpSeq}`;
}

/** Reset compteur (tests uniquement). */
export function resetLiveSubmitOpSeqForTests(): void {
  liveSubmitOpSeq = 0;
}

/**
 * Sélection locale différente de la réponse confirmée « effective ».
 */
export function isLiveSelectionDirty(
  selectedId: string | null | undefined,
  monOptionId: string | null | undefined
): boolean {
  const selected = selectedId ?? null;
  const confirmed = monOptionId ?? null;
  if (selected === null) return false;
  return selected !== confirmed;
}

/**
 * Réponse confirmée effective pour dirty-check :
 * après POST réussi + GET fail, l’option soumise compte comme confirmée locale
 * (sans idempotence serveur).
 */
export function effectiveConfirmedOptionId(input: {
  monOptionId: string | null | undefined;
  reconcile: LiveReconcileState;
  questionId: string | null | undefined;
}): string | null {
  const qid = input.questionId ?? null;
  const r = input.reconcile;
  if (
    qid &&
    (r.kind === "awaiting_reload" ||
      r.kind === "reload_failed" ||
      (r.kind === "uncertain" && r.optionId != null)) &&
    r.questionId === qid &&
    r.optionId
  ) {
    // uncertain : ne pas traiter comme confirmée (limite protocole)
    if (r.kind === "uncertain") {
      return input.monOptionId ?? null;
    }
    return r.optionId;
  }
  return input.monOptionId ?? null;
}

/**
 * Libellé stable du bouton live.
 */
export function liveSubmitLabel(
  hasConfirmed: boolean,
  saving: boolean
): string {
  if (saving) return "Enregistrement…";
  return hasConfirmed ? "Modifier ma réponse" : "Enregistrer";
}

/**
 * Bouton de soumission live actif ?
 */
export function canSubmitLiveAnswer(input: {
  ouverte: boolean;
  saving: boolean;
  selectedId: string | null | undefined;
  monOptionId: string | null | undefined;
  reconcile: LiveReconcileState;
}): boolean {
  if (!input.ouverte || input.saving) return false;
  if (input.reconcile.kind !== "idle") return false;
  const selected = input.selectedId ?? null;
  if (!selected) return false;
  return isLiveSelectionDirty(selected, input.monOptionId);
}

/**
 * Validation immédiate avant POST à partir du détail courant (detailRef).
 */
export function validateLiveSubmitBeforePost(input: {
  surveyId: string;
  detailSurveyId: string | null | undefined;
  phase: string | null | undefined;
  questionId: string | null | undefined;
  expectedQuestionId: string;
  optionId: string | null | undefined;
  optionIds: string[];
  monOptionId: string | null | undefined;
  reconcile: LiveReconcileState;
  saving: boolean;
}): { ok: true; optionId: string } | { ok: false; reason: string } {
  if (input.saving) return { ok: false, reason: "saving" };
  if (input.reconcile.kind !== "idle") {
    return { ok: false, reason: "reconcile_lock" };
  }
  if (!input.detailSurveyId || input.detailSurveyId !== input.surveyId) {
    return { ok: false, reason: "survey_mismatch" };
  }
  if (input.phase !== "question_ouverte") {
    return { ok: false, reason: "phase" };
  }
  if (!input.questionId || input.questionId !== input.expectedQuestionId) {
    return { ok: false, reason: "question_mismatch" };
  }
  const optionId = input.optionId ?? null;
  if (!optionId) return { ok: false, reason: "no_selection" };
  if (!input.optionIds.includes(optionId)) {
    return { ok: false, reason: "invalid_option" };
  }
  const confirmed = effectiveConfirmedOptionId({
    monOptionId: input.monOptionId,
    reconcile: input.reconcile,
    questionId: input.questionId,
  });
  if (!isLiveSelectionDirty(optionId, confirmed)) {
    return { ok: false, reason: "not_dirty" };
  }
  return { ok: true, optionId };
}

/**
 * Purge un choix local non confirmé.
 */
export function purgeUnconfirmedLiveSelection(
  map: Record<string, string>,
  questionId: string,
  monOptionId: string | null | undefined
): { next: Record<string, string>; changed: boolean } {
  const confirmed = monOptionId ?? null;
  const current = map[questionId];
  if (current === undefined) {
    return { next: map, changed: false };
  }
  if (confirmed === null) {
    const next = { ...map };
    delete next[questionId];
    return { next, changed: true };
  }
  if (current === confirmed) {
    return { next: map, changed: false };
  }
  return { next: { ...map, [questionId]: confirmed }, changed: true };
}

/**
 * Clear total des sélections locales (nouveau Quiz / live disparu / clôture).
 */
export function clearLiveSelectionMap(
  map: Record<string, string>
): { next: Record<string, string>; changed: boolean } {
  if (Object.keys(map).length === 0) return { next: map, changed: false };
  return { next: {}, changed: true };
}

export function shouldPurgeLocalLiveSelection(
  phase: string | null | undefined
): boolean {
  return (
    phase === "question_fermee" ||
    phase === "corrige_question" ||
    phase === "attente" ||
    !phase
  );
}

export function shouldScrollToNewLiveQuestion(
  prevQuestionId: string | null | undefined,
  nextQuestionId: string | null | undefined
): boolean {
  if (!nextQuestionId) return false;
  return prevQuestionId !== nextQuestionId;
}

/**
 * Progression : N = questionPosition (1-based) si fourni ; sinon repli ordre+1.
 * T = questionsTotal. Affiche N/T seulement si cohérents.
 */
export function formatLiveQuestionProgress(input: {
  ordre?: number | null;
  questionPosition?: number | null;
  questionsTotal?: number | null;
}): string | null {
  let n: number | null = null;
  if (
    typeof input.questionPosition === "number" &&
    Number.isFinite(input.questionPosition) &&
    input.questionPosition >= 1
  ) {
    n = Math.floor(input.questionPosition);
  } else if (
    typeof input.ordre === "number" &&
    Number.isFinite(input.ordre) &&
    input.ordre >= 0
  ) {
    // Repli serveur ancien — peut être faux si ordres discontinus
    n = Math.floor(input.ordre) + 1;
  }
  if (n == null) return null;

  const total = input.questionsTotal;
  const totalOk =
    typeof total === "number" &&
    Number.isFinite(total) &&
    total > 0 &&
    n <= total &&
    // Si position réelle fournie, exiger aussi total
    (input.questionPosition == null ||
      (typeof input.questionPosition === "number" &&
        input.questionPosition >= 1));

  if (
    typeof input.questionPosition === "number" &&
    input.questionPosition >= 1 &&
    totalOk
  ) {
    return `Question ${n} sur ${total}`;
  }
  if (
    input.questionPosition == null &&
    totalOk &&
    typeof input.ordre === "number"
  ) {
    // Ancien serveur : N/T seulement si N≤T (heuristique)
    return `Question ${n} sur ${total}`;
  }
  return `Question ${n}`;
}

export function liveStatusMessage(input: {
  phase: string | null | undefined;
  serverMessage?: string | null;
  monOptionId: string | null | undefined;
  dirty: boolean;
  reconcile: LiveReconcileState;
  diffusionTerminee?: boolean | null;
  syncDegraded?: boolean;
}): string {
  if (input.syncDegraded) {
    return "Synchronisation temporairement indisponible. Réessai automatique en cours.";
  }
  if (input.reconcile.kind === "uncertain") {
    return "Résultat d'enregistrement incertain. Actualisez pour vérifier votre réponse avant de réessayer.";
  }
  if (input.reconcile.kind === "awaiting_reload") {
    return "Réponse enregistrée — vérification…";
  }
  if (input.reconcile.kind === "reload_failed") {
    return "Réponse enregistrée, mais l'écran n'a pas pu être actualisé. Utilisez Actualiser pour vérifier.";
  }
  if (input.diffusionTerminee && input.phase === "corrige_question") {
    return "Les questions sont terminées. Le Quiz n'est pas encore clôturé.";
  }
  if (input.phase === "question_ouverte") {
    if (input.dirty) {
      return "Vous avez changé de choix. Appuyez sur Modifier ma réponse pour l'enregistrer.";
    }
    if (input.monOptionId) {
      return "Réponse enregistrée";
    }
    return "Choisissez une réponse";
  }
  if (input.phase === "question_fermee") {
    return "Réponses fermées — en attente de la suite";
  }
  if (input.phase === "corrige_question") {
    return input.serverMessage?.trim() || "Corrigé de la question";
  }
  if (input.phase === "attente") {
    return "En attente de la prochaine question";
  }
  return (
    input.serverMessage?.trim() || "En attente de la prochaine question"
  );
}

/**
 * Classification du contexte après await (POST / GET / catch).
 */
export type LiveSubmitAftermath =
  | "apply_full"
  | "apply_same_question_closed"
  | "discard_ui";

/**
 * Décide si les effets UI d’une opération POST peuvent s’appliquer.
 */
export function classifyLiveSubmitAftermath(input: {
  ctx: LiveSubmitOpContext;
  screenAlive: boolean;
  currentSurveyId: string | null | undefined;
  currentQuestionId: string | null | undefined;
  currentPhase: string | null | undefined;
  currentScreenGeneration: number;
}): LiveSubmitAftermath {
  if (!input.screenAlive) return "discard_ui";
  if (input.currentScreenGeneration !== input.ctx.screenGeneration) {
    return "discard_ui";
  }
  if (input.currentSurveyId !== input.ctx.surveyId) return "discard_ui";
  if (input.currentQuestionId !== input.ctx.questionId) return "discard_ui";
  if (input.currentPhase === "question_ouverte") return "apply_full";
  return "apply_same_question_closed";
}

/**
 * Peut-on écrire un verrou de réconciliation pour cette opération ?
 */
export function canWriteLiveReconcile(
  next: LiveReconcileState,
  current: LiveReconcileState,
  aftermath: LiveSubmitAftermath
): boolean {
  if (aftermath === "discard_ui") return false;
  if (aftermath === "apply_same_question_closed") {
    // Pas de verrou submit sur question fermée — idle seulement
    return next.kind === "idle";
  }
  if (next.kind === "idle") {
    // Ne pas effacer le verrou d’une autre opération
    if (current.kind !== "idle" && "opId" in current && "opId" in next === false) {
      return true; // idle n'a pas opId
    }
    if (current.kind !== "idle" && "opId" in current) {
      // Autoriser idle seulement si on libère volontairement après closed
      return true;
    }
    return true;
  }
  if ("opId" in next && current.kind !== "idle" && "opId" in current) {
    // Ne pas écraser le verrou d’une autre op
    if (current.opId !== next.opId) return false;
  }
  return true;
}

/**
 * Libération du verrou saving : uniquement si cette op détient le verrou.
 */
export function shouldReleaseSavingLock(input: {
  opId: string;
  activeSavingOpId: string | null | undefined;
}): boolean {
  return input.activeSavingOpId === input.opId;
}

/**
 * Après GET : résolution reconcile (ne lève pas uncertain sur ancienne réponse).
 */
export function resolveReconcileAfterDetail(input: {
  reconcile: LiveReconcileState;
  questionId: string | null | undefined;
  monOptionId: string | null | undefined;
  phase: string | null | undefined;
}): LiveReconcileState {
  const r = input.reconcile;
  if (r.kind === "idle") return r;

  const qid = input.questionId ?? null;
  if (qid !== r.questionId) {
    return { kind: "idle" };
  }
  if (input.phase !== "question_ouverte") {
    return { kind: "idle" };
  }

  if (r.kind === "awaiting_reload" || r.kind === "reload_failed") {
    if (input.monOptionId === r.optionId) {
      return { kind: "idle" };
    }
    return {
      kind: "reload_failed",
      questionId: r.questionId,
      optionId: r.optionId,
      opId: r.opId,
    };
  }

  // uncertain : débloquer seulement si le serveur confirme l’option espérée
  if (r.optionId != null && input.monOptionId === r.optionId) {
    return { kind: "idle" };
  }
  return r;
}

export function shouldApplyLiveSelectionFromDetail(input: {
  responseQuestionId: string | null | undefined;
  activeQuestionId: string | null | undefined;
}): boolean {
  if (!input.responseQuestionId || !input.activeQuestionId) return false;
  return input.responseQuestionId === input.activeQuestionId;
}

/** Coordination scroll différé (tokens). */
export type LiveScrollRequest = {
  token: number;
  surveyId: string;
  questionId: string;
};

export function shouldExecuteLiveScroll(input: {
  request: LiveScrollRequest;
  latestToken: number;
  screenAlive: boolean;
  currentSurveyId: string | null | undefined;
  currentQuestionId: string | null | undefined;
}): boolean {
  if (!input.screenAlive) return false;
  if (input.request.token !== input.latestToken) return false;
  if (input.currentSurveyId !== input.request.surveyId) return false;
  if (input.currentQuestionId !== input.request.questionId) return false;
  return true;
}

/**
 * Planifie un scroll : incrémente le token et retourne la requête.
 */
export function nextLiveScrollRequest(input: {
  prevToken: number;
  surveyId: string;
  questionId: string;
}): { token: number; request: LiveScrollRequest } {
  const token = input.prevToken + 1;
  return {
    token,
    request: {
      token,
      surveyId: input.surveyId,
      questionId: input.questionId,
    },
  };
}

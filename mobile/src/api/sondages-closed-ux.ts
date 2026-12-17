/**
 * Helpers purs — post-clôture Quiz / Sondage (phase 4C).
 */

export type ClosedParticipationStatus = "complete" | "partial" | "absent";

/**
 * Libellé de nature du contenu (Quiz vs Sondage).
 */
export function surveyContentKindLabel(
  kind: string | null | undefined,
  kindLabel?: string | null
): string {
  if (kindLabel && kindLabel.trim()) return kindLabel.trim();
  if (kind === "Quiz") return "Quiz";
  return "Sondage";
}

/**
 * Compte les questions distinctes ayant au moins une réponse affichable.
 * Les modifications successives d’une même question = une seule participation.
 */
export function countAnsweredQuestions(
  questions: Array<{ reponses: string[] }>
): { answered: number; total: number } {
  const total = questions.length;
  const answered = questions.filter((q) => q.reponses.length > 0).length;
  return { answered, total };
}

/**
 * Statut de participation personnelle après clôture.
 */
export function classifyClosedParticipation(input: {
  aRepondu: boolean;
  questions: Array<{ reponses: string[] }>;
}): ClosedParticipationStatus {
  const { answered, total } = countAnsweredQuestions(input.questions);
  if (!input.aRepondu || answered === 0) return "absent";
  if (total > 0 && answered >= total) return "complete";
  if (answered > 0 && answered < total) return "partial";
  return "absent";
}

/**
 * Message de participation / clôture (terminologie Quiz|Sondage).
 */
export function closedParticipationMessage(input: {
  kind: string | null | undefined;
  kindLabel?: string | null;
  aRepondu: boolean;
  questions: Array<{ reponses: string[] }>;
}): string {
  const label = surveyContentKindLabel(input.kind, input.kindLabel);
  const status = classifyClosedParticipation(input);
  const { answered, total } = countAnsweredQuestions(input.questions);

  if (status === "absent") {
    return `Ce ${label} est terminé. Vous n'avez pas répondu.`;
  }
  if (status === "partial") {
    const qWord = answered > 1 ? "questions" : "question";
    return `Merci. Vous avez répondu à ${answered} ${qWord} sur ${total}.`;
  }
  return "Merci pour vos réponses.";
}

/**
 * Libellé de justesse pour une question de synthèse.
 * Non répondu → « Sans réponse » (jamais « Réponse incorrecte »).
 */
export function closedQuestionVerdictLabel(input: {
  hasAnswer: boolean;
  estCorrecte: boolean | null | undefined;
}): string | null {
  if (!input.hasAnswer) return "Sans réponse";
  if (typeof input.estCorrecte !== "boolean") return null;
  return input.estCorrecte ? "Bonne réponse" : "Réponse incorrecte";
}

/**
 * Afficher « Sans réponse » dans la zone réponses (hors bloc corrigé).
 * Si le corrigé est publié, le même libellé est déjà rendu via
 * {@link closedQuestionVerdictLabel} — éviter le doublon (A54-07).
 */
export function shouldShowStandaloneSansReponse(input: {
  hasAnswer: boolean;
  corrigePublie: boolean;
}): boolean {
  return !input.hasAnswer && !input.corrigePublie;
}

/**
 * Afficher le bloc corrigé (bonne réponse / explication) seulement si publié.
 */
export function shouldShowClosedCorrige(corrigePublie: boolean | undefined): boolean {
  return Boolean(corrigePublie);
}

/**
 * Accès résultats collectifs.
 */
export function collectiveAccessState(published: boolean): {
  enabled: boolean;
  label: string;
  hint: string | null;
} {
  if (published) {
    return {
      enabled: true,
      label: "Résultats collectifs",
      hint: null,
    };
  }
  return {
    enabled: false,
    label: "Résultats collectifs",
    hint: "Pas encore publiés",
  };
}

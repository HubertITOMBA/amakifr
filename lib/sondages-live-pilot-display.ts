/**
 * Numérotation affichée du pilote Web ADMIN « En direct ».
 *
 * Convention : numéro humain = position 1-based dans la liste de référence
 * triée par `ordre` asc (puis `id`), indépendamment de la valeur brute de `ordre`.
 * Aligné conceptuellement sur `computeLiveQuestionPosition` (API mobile),
 * sans dépendance vers le code mobile.
 */

export type LivePilotDisplayQuestion = {
  id: string;
  ordre: number;
};

/**
 * Retourne une copie triée pour le pilotage (ordre asc, id en départage).
 * Ne mute pas le tableau source.
 *
 * @param questions - Questions du quiz
 */
export function sortLivePilotQuestionsByOrdre<T extends LivePilotDisplayQuestion>(
  questions: readonly T[]
): T[] {
  return [...questions].sort((a, b) => {
    if (a.ordre !== b.ordre) return a.ordre - b.ordre;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Position 1-based d'une question dans la liste de référence déjà triée.
 * Retourne `null` si l'id est absent / invalide (pas de numéro fictif).
 *
 * @param questionsReferenceSorted - Liste complète triée (toutes questions)
 * @param questionId - Identifiant de la question à numéroter
 */
export function livePilotQuestionPosition(
  questionsReferenceSorted: ReadonlyArray<{ id: string }>,
  questionId: string | null | undefined
): number | null {
  if (!questionId) return null;
  const idx = questionsReferenceSorted.findIndex((q) => q.id === questionId);
  if (idx < 0) return null;
  return idx + 1;
}

/**
 * Préfixe « Qn » pour les listes du pilote.
 *
 * @param position - Position 1-based ou null
 */
export function livePilotQuestionPrefix(
  position: number | null
): string | null {
  if (position == null || !Number.isFinite(position) || position < 1) {
    return null;
  }
  return `Q${Math.floor(position)}`;
}

/**
 * Libellé « Question X sur Y » — null si position inconnue.
 *
 * @param position - Position 1-based
 * @param total - Nombre total de questions de référence
 */
export function formatLivePilotQuestionProgress(
  position: number | null,
  total: number
): string | null {
  if (position == null || position < 1 || total < 1) return null;
  if (position > total) return null;
  return `Question ${position} sur ${total}`;
}

/**
 * Libellé du bouton d'ouverture — null si position inconnue.
 *
 * @param position - Position 1-based de la prochaine question EnAttente
 */
export function formatLivePilotOpenQuestionLabel(
  position: number | null
): string | null {
  if (position == null || position < 1) return null;
  return `Ouvrir la question ${position}`;
}

/**
 * Statistiques de réponses par question (pilote ADMIN Quiz en direct).
 *
 * Le numérateur doit porter sur la **même** population que le dénominateur
 * (adhérents **Actifs avec fiche**, tout rôle — voir `sondages-admin-eligible.ts`).
 * Ne pas plafonner un pourcentage incohérent.
 */

/**
 * Compte les adhérents distincts ayant au moins un item pour la question.
 * Ne compte pas les options multiples comme autant de participants.
 *
 * @param rows - Lignes { adherentId } (une par item ou déjà dédupliquées)
 */
export function countDistinctRespondentsForQuestion(
  rows: Array<{ adherentId: string }>
): number {
  return new Set(rows.map((r) => r.adherentId)).size;
}

/**
 * Calcule réponses, effectif éligible et pourcentage formaté (fr-FR).
 *
 * @param reponses - Nombre d'adhérents distincts ayant répondu
 * @param eligibles - Dénominateur (adhérents éligibles)
 */
export function computeLiveQuestionStats(
  reponses: number,
  eligibles: number
): {
  reponses: number;
  eligibles: number;
  percent: number | null;
  percentLabel: string;
} {
  const safeRep = Math.max(0, reponses);
  const safeElig = Math.max(0, eligibles);
  if (safeElig === 0) {
    return {
      reponses: safeRep,
      eligibles: 0,
      percent: null,
      percentLabel: "—",
    };
  }
  const percent = Math.round((safeRep / safeElig) * 1000) / 10;
  const percentLabel = `${percent.toLocaleString("fr-FR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
  return {
    reponses: safeRep,
    eligibles: safeElig,
    percent,
    percentLabel,
  };
}
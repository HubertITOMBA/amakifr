/**
 * Affichage honnête des effectifs / taux collectifs (phase 4D — Lot D5).
 * Ne recalcule pas le serveur — pure présentation.
 */

export type CollectiveEffectifInput = {
  totalReponses: number;
  totalAdherentsActifs: number;
  tauxParticipation: number;
  /** Absent sur anciennes API → traité comme inconnu (pas 0 inventé). */
  effectifHistoriqueDisponible?: boolean | null;
};

export type CollectiveEffectifLabels = {
  /** Toujours les réponses connues. */
  reponsesLine: string;
  effectifLine: string;
  tauxLine: string;
};

/**
 * Libellés participation collective selon disponibilité de l’effectif historique.
 *
 * Distingue explicitement :
 * - `false` : historique non conservé côté contrat actuel ;
 * - `undefined` / `null` : contrat ancien — disponibilité non établissable ;
 * - `true` + effectif 0 ou positif : affichage numérique (taux seulement si positif).
 */
export function formatCollectiveEffectifLabels(
  data: CollectiveEffectifInput
): CollectiveEffectifLabels {
  const reponsesLine = `${data.totalReponses} réponse(s)`;
  const flag = data.effectifHistoriqueDisponible;

  if (flag === false) {
    return {
      reponsesLine,
      effectifLine: "Effectif à la clôture : Non conservé",
      tauxLine: "Taux de participation : Non calculable",
    };
  }

  if (flag == null) {
    return {
      reponsesLine,
      effectifLine: "Effectif à la clôture : Non disponible",
      tauxLine: "Taux de participation : Non calculable",
    };
  }

  // flag === true
  if (data.totalAdherentsActifs === 0) {
    return {
      reponsesLine,
      effectifLine: "Effectif à la clôture : 0",
      tauxLine: "Taux de participation : Non calculable",
    };
  }

  return {
    reponsesLine,
    effectifLine: `Effectif à la clôture : ${data.totalAdherentsActifs}`,
    tauxLine: `Taux de participation : ${data.tauxParticipation} %`,
  };
}

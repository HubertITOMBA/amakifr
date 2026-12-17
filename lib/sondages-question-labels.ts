/**
 * Libellés français des types de question (Quiz / sondages).
 */

const QUESTION_TYPE_LABELS: Record<string, string> = {
  ChoixUnique: "Choix unique",
  ChoixMultiple: "Choix multiple",
  TexteLibre: "Texte libre",
  Matrice: "Matrice",
};

/**
 * Retourne le libellé affichable d'un type de question.
 * Un type inconnu est renvoyé tel quel.
 *
 * @param type - Valeur de l'enum `SondageQuestionType`
 */
export function sondageQuestionTypeLabel(type: string): string {
  return QUESTION_TYPE_LABELS[type] ?? type;
}

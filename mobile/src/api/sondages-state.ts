/**
 * Helpers purs sondages mobile.
 */

export type SondageErrorContext =
  | "load"
  | "submit"
  | "reload_after_submit";

/**
 * Issue UI après une tentative d’enregistrement.
 * - saved : POST réussi
 * - saved_reload_failed : POST réussi, GET détail échoué
 * - business_rejected : refus métier confirmé (4xx métier, avant/pendant contrôles)
 * - uncertain : réseau, timeout, 5xx, ou autre — persistance non connue
 */
export type SurveySubmitUiOutcome =
  | "saved"
  | "saved_reload_failed"
  | "business_rejected"
  | "uncertain";

const BUSINESS_REJECT_STATUSES = new Set([400, 403, 404, 409]);
const BUSINESS_REJECT_CODES = new Set([
  "VALIDATION_ERROR",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "PAYMENT_ALREADY_PENDING",
  "PAYMENT_EXCEEDS_REMAINING",
]);

/**
 * Classe le résultat d’un submit côté UI (sans secrets).
 * HTTP 5xx n’est **pas** traité comme échec confirmé de persistance.
 *
 * @param error - Erreur API ou null si succès HTTP
 */
export function classifySurveySubmitOutcome(
  error: { status: number; code: string } | null
): SurveySubmitUiOutcome {
  if (!error) return "saved";
  if (
    error.status === 0 ||
    error.code === "NETWORK_ERROR" ||
    error.code === "REQUEST_TIMEOUT"
  ) {
    return "uncertain";
  }
  if (error.status >= 500) {
    return "uncertain";
  }
  if (
    BUSINESS_REJECT_STATUSES.has(error.status) ||
    BUSINESS_REJECT_CODES.has(error.code)
  ) {
    return "business_rejected";
  }
  // 401/429/autres : ne pas affirmer l’absence de persistance
  return "uncertain";
}

/**
 * Message utilisateur selon le contexte (chargement vs enregistrement).
 *
 * @param error - Erreur API client
 * @param context - Contexte d'affichage
 */
export function sondageErrorMessage(
  error: {
    status: number;
    code: string;
    message: string;
  },
  context: SondageErrorContext = "load"
): string {
  if (context === "reload_after_submit") {
    return "Réponse enregistrée, mais l'écran n'a pas pu être actualisé. Utilisez Actualiser pour vérifier.";
  }

  if (context === "submit") {
    const outcome = classifySurveySubmitOutcome(error);
    if (outcome === "uncertain") {
      return "Nous n'avons pas pu confirmer l'enregistrement de votre réponse. Actualisez pour vérifier.";
    }
    if (outcome === "business_rejected") {
      return error.message || "Enregistrement refusé.";
    }
    return error.message || "Impossible d'enregistrer la réponse.";
  }

  if (error.code === "REQUEST_TIMEOUT") {
    return "Délai dépassé. Actualisez pour réessayer.";
  }
  if (error.status === 0 || error.code === "NETWORK_ERROR") {
    return "Serveur injoignable";
  }
  if (error.status === 403 || error.code === "FORBIDDEN") {
    return error.message || "Ce sondage est maintenant clôturé.";
  }
  if (error.status >= 500) {
    return "Impossible de charger les sondages";
  }
  return error.message || "Impossible de charger les sondages";
}

export function formatSurveyProgress(
  requiredAnswered: number,
  requiredTotal: number
): string {
  if (requiredTotal <= 0) return "Aucune question obligatoire";
  return `${requiredAnswered} question${requiredAnswered !== 1 ? "s" : ""} obligatoire${requiredAnswered !== 1 ? "s" : ""} sur ${requiredTotal} complétée${requiredAnswered !== 1 ? "s" : ""}`;
}

export function formatSurveyPeriod(dateDebut: string, dateFin: string): string {
  try {
    const d1 = new Date(dateDebut);
    const d2 = new Date(dateFin);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return "—";
    const fmt = (d: Date) =>
      new Intl.DateTimeFormat("fr-FR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(d);
    return `${fmt(d1)} → ${fmt(d2)}`;
  } catch {
    return "—";
  }
}

/**
 * Filtre liste « À répondre » — même règle que summary / isSurveyToComplete.
 */
export function filterSurveysToAnswer<
  T extends { estComplet: boolean; modifiable: boolean },
>(items: T[]): T[] {
  return items.filter((s) => !s.estComplet && s.modifiable);
}

/**
 * Compteur accueil (miroir backend countSurveysToComplete).
 */
export function countSurveysToAnswer(
  items: Array<{ estComplet: boolean; modifiable: boolean }>
): number {
  return filterSurveysToAnswer(items).length;
}

/**
 * Affiche bannière / tuile Sondages sur l'accueil uniquement si summary > 0.
 * Source de vérité : GET /api/v1/me/sondages?summary=1 → aCompleterCount.
 *
 * @param aCompleterCount - Compteur renvoyé par le summary API
 */
export function shouldShowHomeSurveyCta(aCompleterCount: number): boolean {
  return Number.isFinite(aCompleterCount) && aCompleterCount > 0;
}

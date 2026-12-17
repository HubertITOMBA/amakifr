/**
 * Helpers purs — synchronisation Quiz En direct (polling mobile).
 * Pas d’effet de bord : testables sans React Native.
 */

export const LIVE_POLL_FAST_MS = 2500;
export const LIVE_POLL_SLOW_MS = 15000;
export const LIVE_SYNC_FAIL_THRESHOLD = 3;

export type LivePollMode = "off" | "fast" | "slow";

/**
 * Détermine le mode de polling selon l’état du questionnaire.
 * - Quiz ouvert / modifiable → rapide
 * - Quiz En direct clôturé encore affiché → lent (publications / retraits)
 * - Sinon → off
 *
 * @param detail - Fragment d’état détail
 */
export function resolveLivePollMode(detail: {
  modeEnDirect?: boolean | null;
  modifiable?: boolean | null;
} | null): LivePollMode {
  if (!detail?.modeEnDirect) return "off";
  if (detail.modifiable) return "fast";
  return "slow";
}

/**
 * Intervalle en ms pour un mode de polling.
 *
 * @param mode - Mode résolu
 */
export function livePollIntervalMs(mode: LivePollMode): number {
  if (mode === "fast") return LIVE_POLL_FAST_MS;
  if (mode === "slow") return LIVE_POLL_SLOW_MS;
  return 0;
}

/**
 * True si la réponse réseau doit être appliquée (génération encore courante).
 *
 * @param responseGeneration - Génération au départ de la requête
 * @param currentGeneration - Génération actuelle de l’écran
 */
export function shouldApplySurveyFetch(
  responseGeneration: number,
  currentGeneration: number
): boolean {
  return responseGeneration === currentGeneration;
}

/**
 * Après un détail frais : faut-il vider les résultats collectifs locaux ?
 *
 * @param detail - Détail serveur
 */
export function shouldClearCollectiveResults(detail: {
  resultatsCollectifsPublies?: boolean | null;
}): boolean {
  return !detail.resultatsCollectifsPublies;
}

/**
 * Indique si l’UI doit signaler une sync dégradée après échecs répétés.
 *
 * @param consecutiveFailures - Compteur d’échecs GET
 */
export function shouldShowSyncDegraded(consecutiveFailures: number): boolean {
  return consecutiveFailures >= LIVE_SYNC_FAIL_THRESHOLD;
}

/**
 * Compare deux snapshots live pour détecter une régression d’état
 * (réponse obsolète plus ancienne que l’état déjà affiché).
 * Heuristique : score d’avancement par question (EnAttente < Ouverte < Fermee < CorrigeRevele).
 *
 * @param previous - Snapshot précédent (états live des questions)
 * @param incoming - Snapshot entrant
 * @returns true si incoming semble strictement plus ancien
 */
export function isLiveSnapshotRegression(
  previous: Array<{ id: string; liveEtat?: string | null }> | null | undefined,
  incoming: Array<{ id: string; liveEtat?: string | null }> | null | undefined
): boolean {
  if (!previous?.length || !incoming?.length) return false;
  const rank = (etat: string | null | undefined) => {
    switch (etat) {
      case "CorrigeRevele":
        return 3;
      case "Fermee":
        return 2;
      case "Ouverte":
        return 1;
      default:
        return 0;
    }
  };
  const prevMap = new Map(previous.map((q) => [q.id, rank(q.liveEtat)]));
  let prevScore = 0;
  let nextScore = 0;
  for (const q of incoming) {
    prevScore += prevMap.get(q.id) ?? 0;
    nextScore += rank(q.liveEtat);
  }
  return nextScore < prevScore;
}

/**
 * Coordination des mises à jour asynchrones du détail Quiz / publications.
 * Helpers purs + petit contrôleur testable (sans React Native).
 */

import {
  shouldApplySurveyFetch,
  shouldClearCollectiveResults,
} from "@/api/sondages-live-sync";

export type PublicationFlags = {
  id: string;
  /** Aligné DTO mobile `corrigePublie` (corrigé global post-clôture). */
  corrigePublie?: boolean | null;
  resultatsCollectifsPublies?: boolean | null;
};

export type CollectiveApplyDecision =
  | { action: "clear" }
  | { action: "set"; results: unknown }
  | { action: "noop" };

/**
 * Décide si une réponse collective (succès) peut être appliquée.
 */
export function decideCollectiveSuccess(args: {
  responseGeneration: number;
  currentGeneration: number;
  responseSurveyId: string;
  currentSurveyId: string | null | undefined;
  currentResultatsPublies: boolean | null | undefined;
  results: unknown;
  screenAlive: boolean;
}): CollectiveApplyDecision {
  if (!args.screenAlive) return { action: "noop" };
  if (
    !shouldApplySurveyFetch(args.responseGeneration, args.currentGeneration)
  ) {
    return { action: "noop" };
  }
  if (!args.currentSurveyId || args.currentSurveyId !== args.responseSurveyId) {
    return { action: "noop" };
  }
  if (!args.currentResultatsPublies) {
    return { action: "clear" };
  }
  return { action: "set", results: args.results };
}

/**
 * Décide si un échec de récupération collective peut muter l’état.
 * Une erreur obsolète ne doit pas effacer des collectifs plus récents.
 */
export function decideCollectiveFailure(args: {
  responseGeneration: number;
  currentGeneration: number;
  responseSurveyId: string;
  currentSurveyId: string | null | undefined;
  currentResultatsPublies: boolean | null | undefined;
  screenAlive: boolean;
}): CollectiveApplyDecision {
  if (!args.screenAlive) return { action: "noop" };
  if (
    !shouldApplySurveyFetch(args.responseGeneration, args.currentGeneration)
  ) {
    return { action: "noop" };
  }
  if (!args.currentSurveyId || args.currentSurveyId !== args.responseSurveyId) {
    return { action: "noop" };
  }
  // Droits encore ouverts : ne pas purger sur simple échec réseau.
  if (args.currentResultatsPublies) {
    return { action: "noop" };
  }
  return { action: "clear" };
}

/**
 * Indique si un détail entrant peut encore écraser l’UI (génération + id + alive).
 */
export function shouldCommitSurveyDetail(args: {
  responseGeneration: number;
  currentGeneration: number;
  responseSurveyId: string;
  expectedSurveyId: string | null | undefined;
  screenAlive: boolean;
}): boolean {
  if (!args.screenAlive) return false;
  if (
    !shouldApplySurveyFetch(args.responseGeneration, args.currentGeneration)
  ) {
    return false;
  }
  if (!args.expectedSurveyId || args.expectedSurveyId !== args.responseSurveyId) {
    return false;
  }
  return true;
}

/**
 * Après commit d’un détail : faut-il purger score / corrigé locaux ?
 * (délégué au contenu serveur du détail — helper pour tests des 4 combinaisons)
 */
export function publicationVisibilitySnapshot(detail: PublicationFlags): {
  corrigeVisible: boolean;
  collectifsVisibles: boolean;
  shouldClearCollective: boolean;
} {
  const corrigeVisible = Boolean(detail.corrigePublie);
  const collectifsVisibles = Boolean(detail.resultatsCollectifsPublies);
  return {
    corrigeVisible,
    collectifsVisibles,
    shouldClearCollective: shouldClearCollectiveResults(detail),
  };
}

/**
 * Compteur d’opérations de chargement manuel — libère `loading` sans dépendre
 * de la génération des données (poll concurrent).
 */
export function createLoadingGate() {
  let inFlight = 0;

  return {
    begin(): void {
      inFlight += 1;
    },
    end(): boolean {
      inFlight = Math.max(0, inFlight - 1);
      return inFlight === 0;
    },
    /** @returns nombre d’opérations encore ouvertes */
    pending(): number {
      return inFlight;
    },
  };
}

/**
 * Indique si une erreur / bannière d’une requête peut encore s’afficher.
 */
export function shouldCommitLoadError(
  responseGeneration: number,
  currentGeneration: number
): boolean {
  return shouldApplySurveyFetch(responseGeneration, currentGeneration);
}

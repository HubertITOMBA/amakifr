/**
 * Filtres et recherche — tableau participation ADMIN (Quiz / sondages).
 */

export type ParticipationParticipant = {
  adherentId: string;
  nomComplet: string;
  civility?: string | null;
  email?: string | null;
  aRepondu: boolean;
  aReponduQuestionLive?: boolean;
};

export type ParticipationFilter = "all" | "repondu" | "non_repondu";

export type LiveParticipationFilter = "all" | "question_repondu" | "question_non_repondu";

/**
 * Normalise une chaîne pour recherche (casse, accents).
 */
export function normalizeParticipationSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Filtre les participants par recherche sur nom complet ou courriel
 * (insensible à la casse et aux accents).
 */
export function filterParticipantsBySearch(
  participants: ParticipationParticipant[],
  search: string
): ParticipationParticipant[] {
  const q = normalizeParticipationSearch(search);
  if (!q) return participants;
  return participants.filter(
    (p) =>
      normalizeParticipationSearch(p.nomComplet).includes(q) ||
      normalizeParticipationSearch(p.email ?? "").includes(q)
  );
}

/**
 * Totaux de participation calculés sur la population complète des adhérents
 * éligibles (jamais sur une liste filtrée par la recherche ou les filtres).
 */
export type ParticipationTotals = {
  totalEligibles: number;
  totalRepondantsEligibles: number;
  /** Pourcentage entier ; `null` si aucun adhérent éligible (taux non calculable). */
  tauxParticipationPct: number | null;
};

/**
 * Calcule les totaux de participation à partir de la liste complète des
 * participants éligibles (un participant = un adhérent unique).
 *
 * @param participants - Participants éligibles (liste non filtrée)
 * @returns Effectif, répondants éligibles et taux (null si effectif nul)
 */
export function computeParticipationTotals(
  participants: { aRepondu: boolean }[]
): ParticipationTotals {
  const totalEligibles = participants.length;
  const totalRepondantsEligibles = participants.filter((p) => p.aRepondu).length;
  const tauxParticipationPct =
    totalEligibles > 0
      ? Math.round((totalRepondantsEligibles / totalEligibles) * 100)
      : null;
  return { totalEligibles, totalRepondantsEligibles, tauxParticipationPct };
}

/**
 * Libellé accordé « 0 réponse », « 1 réponse », « N réponses ».
 *
 * @param n - Nombre de réponses
 */
export function formatReponseCount(n: number): string {
  return n > 1 ? `${n} réponses` : `${n} réponse`;
}

/**
 * Message affiché lorsque la liste de participation est vide, selon la situation.
 *
 * @param args.search - Recherche saisie
 * @param args.statusFilter - Filtre de participation
 * @param args.liveFilter - Filtre question en cours (optionnel)
 * @param args.totalParticipants - Effectif éligible total (optionnel)
 */
export function participationEmptyMessage(args: {
  search: string;
  statusFilter: ParticipationFilter;
  liveFilter?: LiveParticipationFilter;
  totalParticipants?: number;
}): string {
  if (args.totalParticipants === 0) {
    return "Aucun adhérent actif n’est actuellement éligible à ce questionnaire.";
  }
  const hasSearch = args.search.trim().length > 0;
  const hasLive = (args.liveFilter ?? "all") !== "all";
  if (hasSearch) {
    return "Aucun adhérent ne correspond à votre recherche.";
  }
  if (args.statusFilter === "repondu") {
    return "Aucun adhérent éligible n’a encore répondu.";
  }
  if (args.statusFilter === "non_repondu") {
    return "Tous les adhérents éligibles ont répondu.";
  }
  if (hasLive) {
    return "Aucun adhérent ne correspond au filtre de la question en cours.";
  }
  return "Aucun adhérent à afficher.";
}

/**
 * Indique si au moins un filtre ou une recherche non par défaut est actif.
 */
export function hasActiveParticipationFilters(args: {
  search: string;
  statusFilter: ParticipationFilter;
  liveFilter: LiveParticipationFilter;
}): boolean {
  return (
    args.search.trim().length > 0 ||
    args.statusFilter !== "all" ||
    args.liveFilter !== "all"
  );
}

/**
 * Filtre global quiz/sondage (réponse enregistrée au questionnaire).
 */
export function filterParticipantsByStatus(
  participants: ParticipationParticipant[],
  filter: ParticipationFilter
): ParticipationParticipant[] {
  if (filter === "all") return participants;
  if (filter === "repondu") {
    return participants.filter((p) => p.aRepondu);
  }
  return participants.filter((p) => !p.aRepondu);
}

/**
 * Filtre Quiz en direct — réponse à la question courante uniquement.
 */
export function filterParticipantsByLiveQuestion(
  participants: ParticipationParticipant[],
  filter: LiveParticipationFilter,
  liveMode: boolean
): ParticipationParticipant[] {
  if (!liveMode || filter === "all") return participants;
  if (filter === "question_repondu") {
    return participants.filter((p) => p.aReponduQuestionLive === true);
  }
  return participants.filter((p) => p.aReponduQuestionLive !== true);
}

/**
 * Applique recherche + filtres quiz + filtre live optionnel.
 */
export function applyParticipationFilters(args: {
  participants: ParticipationParticipant[];
  search: string;
  statusFilter: ParticipationFilter;
  liveFilter: LiveParticipationFilter;
  liveMode: boolean;
}): ParticipationParticipant[] {
  let list = filterParticipantsBySearch(args.participants, args.search);
  list = filterParticipantsByStatus(list, args.statusFilter);
  list = filterParticipantsByLiveQuestion(list, args.liveFilter, args.liveMode);
  return list;
}
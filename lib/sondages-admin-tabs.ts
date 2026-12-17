/**
 * Navigation des onglets du détail ADMIN Quiz / sondages.
 */

export const ADMIN_SONDAGE_TABS = [
  "edition",
  "participation",
  "synthese",
  "apercu",
] as const;

export type AdminSondageTab = (typeof ADMIN_SONDAGE_TABS)[number];

/**
 * Onglets réellement rendus selon le statut effectif.
 * Le pilote En direct n’est pas un onglet (bandeau au-dessus).
 */
export function availableAdminSondageTabs(
  statusEffectif: string
): AdminSondageTab[] {
  const tabs: AdminSondageTab[] = [];
  if (statusEffectif === "Brouillon") {
    tabs.push("edition");
  }
  tabs.push("participation", "synthese", "apercu");
  return tabs;
}

/**
 * Résout l’onglet à afficher après un chargement / changement d’état.
 */
export function resolveAdminSondageTab(args: {
  previous: string;
  statusEffectif: string;
  sondageId: string;
  previousSondageId: string | null;
}): AdminSondageTab {
  const available = availableAdminSondageTabs(args.statusEffectif);
  const isKnown = (t: string): t is AdminSondageTab =>
    (ADMIN_SONDAGE_TABS as readonly string[]).includes(t);

  if (args.previousSondageId && args.previousSondageId !== args.sondageId) {
    return args.statusEffectif === "Brouillon" ? "edition" : "participation";
  }

  if (isKnown(args.previous) && available.includes(args.previous)) {
    return args.previous;
  }

  if (args.statusEffectif === "Brouillon") return "edition";
  return "participation";
}

/**
 * True si un GET détail peut encore être appliqué.
 */
export function shouldCommitAdminDetailFetch(
  responseGeneration: number,
  currentGeneration: number
): boolean {
  return responseGeneration === currentGeneration;
}

/**
 * Coordination chargement visible vs actualisation silencieuse (détail ADMIN).
 */

/**
 * Compteur d’opérations : `end()` vrai lorsque plus aucune n’est ouverte.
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
    pending(): number {
      return inFlight;
    },
  };
}

/**
 * Distingue génération des données et propriété des indicateurs loading/refreshing.
 */
export function createAdminSondageLoadCoordinator() {
  let generation = 0;
  const visible = createLoadingGate();
  const quiet = createLoadingGate();

  return {
    begin(opts: { quiet?: boolean }): number {
      generation += 1;
      if (opts.quiet) quiet.begin();
      else visible.begin();
      return generation;
    },
    shouldApply(g: number): boolean {
      return g === generation;
    },
    /** True si plus aucun chargement visible. */
    endVisible(startedQuiet: boolean): boolean {
      if (startedQuiet) return false;
      return visible.end();
    },
    endQuiet(startedQuiet: boolean): boolean {
      if (!startedQuiet) return false;
      return quiet.end();
    },
    bumpOnIdChange(): void {
      generation += 1;
    },
    currentGeneration(): number {
      return generation;
    },
  };
}

/**
 * Garde synchrone anti double-déclenchement (dialogues ADMIN).
 */

/**
 * Crée une protection FIFO booléenne, indépendante de React.
 */
export function createSyncActionGuard() {
  let locked = false;

  return {
    /**
     * Tente d’acquérir le verrou.
     * @returns true si l’appelant peut démarrer l’action
     */
    tryBegin(): boolean {
      if (locked) return false;
      locked = true;
      return true;
    },
    end(): void {
      locked = false;
    },
    isLocked(): boolean {
      return locked;
    },
  };
}

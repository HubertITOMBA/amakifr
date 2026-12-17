/**
 * Contrôleur de polling Quiz En direct — testable hors écran React.
 * Pas de WebSocket / SSE : intervalles uniquement.
 */

import {
  livePollIntervalMs,
  resolveLivePollMode,
  type LivePollMode,
} from "@/api/sondages-live-sync";

export type LivePollDetailHint = {
  modeEnDirect?: boolean | null;
  modifiable?: boolean | null;
};

export type LivePollControllerOptions = {
  /** Déclenche un GET détail ; doit respecter lui-même la génération. */
  onTick: () => Promise<void>;
  /** Horloge / timers injectables (tests). */
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  /** État app injecté (tests) — défaut : toujours actif. */
  isAppActive?: () => boolean;
};

/**
 * Crée un contrôleur de cycle de vie du polling.
 *
 * - `setDetailHint` recalcule le mode et (re)programme l’intervalle.
 * - Aucun timer si mode `off` (sondage classique / pas encore chargé).
 * - Un seul intervalle à la fois ; ticks concurrents ignorés via `inFlight`.
 */
export function createLivePollController(options: LivePollControllerOptions) {
  const setIntervalFn = options.setIntervalFn ?? setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? clearInterval;
  const isAppActive = options.isAppActive ?? (() => true);

  let hint: LivePollDetailHint | null = null;
  let mode: LivePollMode = "off";
  let timer: ReturnType<typeof setInterval> | null = null;
  let alive = false;
  let inFlight = false;
  let started = false;

  const clearTimer = () => {
    if (timer != null) {
      clearIntervalFn(timer as unknown as number);
      timer = null;
    }
  };

  const schedule = () => {
    clearTimer();
    if (!alive || !started) return;
    mode = resolveLivePollMode(hint);
    const ms = livePollIntervalMs(mode);
    if (ms <= 0) return;
    timer = setIntervalFn(() => {
      void tick();
    }, ms) as unknown as ReturnType<typeof setInterval>;
  };

  const tick = async () => {
    if (!alive || !started) return;
    if (!isAppActive()) return;
    mode = resolveLivePollMode(hint);
    if (mode === "off") return;
    if (inFlight) return;
    inFlight = true;
    try {
      await options.onTick();
      // Après un tick réussi, resynchroniser l’intervalle (fast ↔ slow).
      if (alive && started) schedule();
    } catch {
      // Timeout / réseau : libérer inFlight (finally) ; pas de throw non géré.
      // L’UI (bandeau sync) reste à la charge de onTick / load.
    } finally {
      inFlight = false;
    }
  };

  return {
    /** Active le contrôleur (focus écran). */
    start(): void {
      alive = true;
      started = true;
      schedule();
      void tick();
    },
    /** Arrête timers et ignore les ticks suivants (blur / unmount). */
    stop(): void {
      alive = false;
      started = false;
      clearTimer();
    },
    /**
     * Met à jour le hint détail (après chargement initial ou poll).
     * Démarre le polling s’il était off et devient fast/slow.
     */
    setDetailHint(next: LivePollDetailHint | null): void {
      hint = next;
      if (!started || !alive) return;
      const prevMode = mode;
      const nextMode = resolveLivePollMode(hint);
      if (nextMode !== prevMode || (nextMode !== "off" && timer == null)) {
        schedule();
        // Chargement initial : off → fast/slow sans quitter l’écran.
        if (prevMode === "off" && nextMode !== "off") {
          void tick();
        }
      }
    },
    /** Retour au premier plan. */
    onAppActive(): void {
      if (!alive || !started) return;
      schedule();
      void tick();
    },
    getMode(): LivePollMode {
      return resolveLivePollMode(hint);
    },
    hasTimer(): boolean {
      return timer != null;
    },
    isInFlight(): boolean {
      return inFlight;
    },
  };
}

export type LivePollController = ReturnType<typeof createLivePollController>;

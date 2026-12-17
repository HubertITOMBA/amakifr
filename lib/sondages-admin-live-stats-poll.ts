/**
 * Coordination du polling des compteurs de question (ADMIN Web).
 * Pas de WebSocket / SSE.
 */

export const ADMIN_LIVE_STATS_POLL_MS = 5000;

export type LiveStatsSnapshot = {
  reponses: number;
  eligibles: number;
  percentLabel: string;
};

export type LiveStatsPollState = {
  snapshot: LiveStatsSnapshot | null;
  stale: boolean;
  loading: boolean;
  error: string | null;
};

export type LiveStatsFetchResult =
  | { ok: true; data: LiveStatsSnapshot }
  | { ok: false; error: string };

/**
 * Contrôleur testable : génération, inFlight, nettoyage, page masquée.
 */
export function createAdminLiveStatsPollController(options: {
  fetchStats: (args: {
    sondageId: string;
    questionId: string;
  }) => Promise<LiveStatsFetchResult>;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  isDocumentVisible?: () => boolean;
  intervalMs?: number;
}) {
  const setIntervalFn = options.setIntervalFn ?? setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? clearInterval;
  const isVisible = options.isDocumentVisible ?? (() => true);
  const intervalMs = options.intervalMs ?? ADMIN_LIVE_STATS_POLL_MS;

  let alive = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let generation = 0;
  let inFlight = false;
  let sondageId: string | null = null;
  let questionId: string | null = null;
  let lastState: LiveStatsPollState = {
    snapshot: null,
    stale: false,
    loading: false,
    error: null,
  };
  let onState: ((s: LiveStatsPollState) => void) | null = null;

  const emit = (next: LiveStatsPollState) => {
    lastState = next;
    onState?.(next);
  };

  const clearTimer = () => {
    if (timer != null) {
      clearIntervalFn(timer as unknown as number);
      timer = null;
    }
  };

  const tick = async (opts?: { force?: boolean }) => {
    if (!alive) return;
    if (!sondageId || !questionId) return;
    if (!opts?.force && !isVisible()) return;
    if (inFlight) return;
    inFlight = true;
    const gen = generation;
    const sid = sondageId;
    const qid = questionId;
    emit({
      snapshot: lastState.snapshot,
      stale: lastState.stale,
      loading: lastState.snapshot == null,
      error: lastState.error,
    });
    try {
      const res = await options.fetchStats({
        sondageId: sid,
        questionId: qid,
      });
      if (!alive || gen !== generation) return;
      if (sondageId !== sid || questionId !== qid) return;
      if (res.ok) {
        emit({
          snapshot: res.data,
          stale: false,
          loading: false,
          error: null,
        });
      } else {
        emit({
          snapshot: lastState.snapshot,
          stale: lastState.snapshot != null,
          loading: false,
          error: res.error,
        });
      }
    } catch {
      if (!alive || gen !== generation) return;
      emit({
        snapshot: lastState.snapshot,
        stale: lastState.snapshot != null,
        loading: false,
        error: "Synchronisation temporairement indisponible",
      });
    } finally {
      if (gen === generation) {
        inFlight = false;
      }
    }
  };

  const schedule = () => {
    clearTimer();
    if (!alive || !sondageId || !questionId) return;
    timer = setIntervalFn(() => {
      void tick();
    }, intervalMs) as unknown as ReturnType<typeof setInterval>;
  };

  return {
    subscribe(cb: (s: LiveStatsPollState) => void) {
      onState = cb;
    },
    start(args: { sondageId: string; questionId: string }): void {
      const questionChanged = questionId !== args.questionId;
      sondageId = args.sondageId;
      questionId = args.questionId;
      alive = true;
      generation += 1;
      inFlight = false;
      if (questionChanged) {
        emit({
          snapshot: null,
          stale: false,
          loading: true,
          error: null,
        });
      }
      schedule();
      void tick({ force: true });
    },
    stop(): void {
      alive = false;
      generation += 1;
      inFlight = false;
      sondageId = null;
      questionId = null;
      clearTimer();
    },
    refreshNow(): void {
      void tick({ force: true });
    },
    onVisibilityChange(visible: boolean): void {
      if (!alive) return;
      if (visible) {
        schedule();
        void tick({ force: true });
      } else {
        clearTimer();
      }
    },
    getState(): LiveStatsPollState {
      return lastState;
    },
    isInFlight(): boolean {
      return inFlight;
    },
    hasTimer(): boolean {
      return timer != null;
    },
  };
}

export type AdminLiveStatsPollController = ReturnType<
  typeof createAdminLiveStatsPollController
>;

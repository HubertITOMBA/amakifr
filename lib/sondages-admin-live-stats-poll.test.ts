import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_LIVE_STATS_POLL_MS,
  createAdminLiveStatsPollController,
} from "@/lib/sondages-admin-live-stats-poll";

describe("createAdminLiveStatsPollController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ignore une réponse de l’ancienne question", async () => {
    vi.useFakeTimers();
    let resolveA!: (v: unknown) => void;
    const fetchStats = vi.fn(async (args: { questionId: string }) => {
      if (args.questionId === "q1") {
        await new Promise((r) => {
          resolveA = r;
        });
        return {
          ok: true as const,
          data: { reponses: 1, eligibles: 10, percentLabel: "10,0 %" },
        };
      }
      return {
        ok: true as const,
        data: { reponses: 7, eligibles: 10, percentLabel: "70,0 %" },
      };
    });
    const states: Array<string | null> = [];
    const c = createAdminLiveStatsPollController({ fetchStats });
    c.subscribe((s) =>
      states.push(s.snapshot ? String(s.snapshot.reponses) : "null")
    );
    c.start({ sondageId: "s1", questionId: "q1" });
    await Promise.resolve();
    c.start({ sondageId: "s1", questionId: "q2" });
    await Promise.resolve();
    resolveA({});
    await Promise.resolve();
    await Promise.resolve();
    expect(c.getState().snapshot?.reponses).toBe(7);
    c.stop();
  });

  it("requête > 5 s : pas de second inFlight", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let started = 0;
    const c = createAdminLiveStatsPollController({
      fetchStats: async () => {
        started += 1;
        await gate;
        return {
          ok: true as const,
          data: { reponses: 0, eligibles: 1, percentLabel: "0,0 %" },
        };
      },
    });
    c.start({ sondageId: "s1", questionId: "q1" });
    expect(started).toBe(1);
    await vi.advanceTimersByTimeAsync(ADMIN_LIVE_STATS_POLL_MS * 2);
    expect(started).toBe(1);
    release();
    await Promise.resolve();
    c.stop();
  });

  it("erreur réseau conserve le snapshot et marque stale", async () => {
    let n = 0;
    const c = createAdminLiveStatsPollController({
      fetchStats: async () => {
        n += 1;
        if (n === 1) {
          return {
            ok: true as const,
            data: { reponses: 4, eligibles: 10, percentLabel: "40,0 %" },
          };
        }
        return { ok: false as const, error: "réseau" };
      },
    });
    c.start({ sondageId: "s1", questionId: "q1" });
    await Promise.resolve();
    await Promise.resolve();
    expect(c.getState().snapshot?.reponses).toBe(4);
    c.refreshNow();
    await Promise.resolve();
    await Promise.resolve();
    expect(c.getState().snapshot?.reponses).toBe(4);
    expect(c.getState().stale).toBe(true);
    expect(c.getState().error).toBe("réseau");
    c.stop();
    expect(c.hasTimer()).toBe(false);
  });

  it("page masquée : pas de tick périodique ; retour : force", async () => {
    vi.useFakeTimers();
    let visible = true;
    const fetchStats = vi.fn(async () => ({
      ok: true as const,
      data: { reponses: 0, eligibles: 1, percentLabel: "0,0 %" },
    }));
    const c = createAdminLiveStatsPollController({
      fetchStats,
      isDocumentVisible: () => visible,
    });
    c.start({ sondageId: "s1", questionId: "q1" });
    await Promise.resolve();
    const afterStart = fetchStats.mock.calls.length;
    visible = false;
    c.onVisibilityChange(false);
    await vi.advanceTimersByTimeAsync(ADMIN_LIVE_STATS_POLL_MS * 3);
    expect(fetchStats.mock.calls.length).toBe(afterStart);
    visible = true;
    c.onVisibilityChange(true);
    expect(fetchStats.mock.calls.length).toBeGreaterThan(afterStart);
    c.stop();
  });
});

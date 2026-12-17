import { afterEach, describe, expect, it, vi } from "vitest";
import { createLivePollController } from "@/api/sondages-live-poll-controller";
import { LIVE_POLL_FAST_MS, LIVE_POLL_SLOW_MS } from "@/api/sondages-live-sync";

describe("createLivePollController — cycle de vie", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("démarrage sans détail → pas de timer ; hint live → polling automatique", async () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    const tickGates: Array<() => void> = [];
    const controller = createLivePollController({
      onTick: async () => {
        ticks.push(Date.now());
        await new Promise<void>((r) => {
          tickGates.push(r);
        });
      },
      isAppActive: () => true,
    });

    controller.start();
    expect(controller.getMode()).toBe("off");
    expect(controller.hasTimer()).toBe(false);
    expect(ticks.length).toBe(0);

    controller.setDetailHint({ modeEnDirect: true, modifiable: true });
    expect(controller.getMode()).toBe("fast");
    expect(controller.hasTimer()).toBe(true);
    // tick immédiat off→fast
    expect(ticks.length).toBe(1);
    tickGates.shift()?.();
    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(LIVE_POLL_FAST_MS);
    expect(ticks.length).toBe(2);
    tickGates.shift()?.();
    await Promise.resolve();

    controller.setDetailHint({ modeEnDirect: true, modifiable: false });
    expect(controller.getMode()).toBe("slow");
    tickGates.shift()?.();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(LIVE_POLL_SLOW_MS);
    expect(ticks.length).toBeGreaterThanOrEqual(3);

    controller.stop();
    expect(controller.hasTimer()).toBe(false);
    const afterStop = ticks.length;
    await vi.advanceTimersByTimeAsync(LIVE_POLL_SLOW_MS * 2);
    expect(ticks.length).toBe(afterStop);
  });

  it("sondage classique → jamais de polling", async () => {
    vi.useFakeTimers();
    const onTick = vi.fn(async () => undefined);
    const controller = createLivePollController({ onTick });
    controller.start();
    controller.setDetailHint({ modeEnDirect: false, modifiable: true });
    expect(controller.getMode()).toBe("off");
    expect(controller.hasTimer()).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onTick).not.toHaveBeenCalled();
    controller.stop();
  });

  it("arrière-plan : pas de tick ; retour : tick + schedule", async () => {
    vi.useFakeTimers();
    let active = true;
    const onTick = vi.fn(async () => undefined);
    const controller = createLivePollController({
      onTick,
      isAppActive: () => active,
    });
    controller.start();
    controller.setDetailHint({ modeEnDirect: true, modifiable: true });
    expect(onTick).toHaveBeenCalledTimes(1);

    active = false;
    await vi.advanceTimersByTimeAsync(LIVE_POLL_FAST_MS * 3);
    expect(onTick).toHaveBeenCalledTimes(1);

    active = true;
    controller.onAppActive();
    expect(onTick).toHaveBeenCalledTimes(2);
    controller.stop();
  });

  it("changement d’id : stop puis start sans multiplier les timers", () => {
    vi.useFakeTimers();
    const onTick = vi.fn(async () => undefined);
    const a = createLivePollController({ onTick });
    a.start();
    a.setDetailHint({ modeEnDirect: true, modifiable: true });
    expect(a.hasTimer()).toBe(true);
    a.stop();
    expect(a.hasTimer()).toBe(false);

    const b = createLivePollController({ onTick });
    b.start();
    b.setDetailHint({ modeEnDirect: true, modifiable: true });
    expect(b.hasTimer()).toBe(true);
    b.stop();
  });

  it("tick concurrent : inFlight empêche l’empilement", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let started = 0;
    const controller = createLivePollController({
      onTick: async () => {
        started += 1;
        await gate;
      },
    });
    controller.start();
    controller.setDetailHint({ modeEnDirect: true, modifiable: true });
    expect(started).toBe(1);
    expect(controller.isInFlight()).toBe(true);

    await vi.advanceTimersByTimeAsync(LIVE_POLL_FAST_MS);
    expect(started).toBe(1);

    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);
    controller.stop();
  });

  it("D2 : échec / timeout du tick libère inFlight", async () => {
    vi.useFakeTimers();
    const controller = createLivePollController({
      onTick: async () => {
        throw new Error("REQUEST_TIMEOUT");
      },
    });
    controller.start();
    controller.setDetailHint({ modeEnDirect: true, modifiable: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);
    controller.stop();
  });

  it("récupération après échec : tick1 échoue, inFlight libre, tick2 réussit, pas d’empilement", async () => {
    vi.useFakeTimers();
    const outcomes: Array<"fail" | "ok"> = [];
    let tickIndex = 0;
    let concurrent = 0;
    let maxConcurrent = 0;

    const controller = createLivePollController({
      onTick: async () => {
        concurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        const n = tickIndex;
        tickIndex += 1;
        try {
          if (n === 0) {
            outcomes.push("fail");
            throw new Error("REQUEST_TIMEOUT");
          }
          outcomes.push("ok");
        } finally {
          concurrent -= 1;
        }
      },
      isAppActive: () => true,
    });

    controller.start();
    controller.setDetailHint({ modeEnDirect: true, modifiable: true });
    // Tick immédiat off→fast réellement exécuté
    expect(tickIndex).toBe(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isInFlight()).toBe(false);
    expect(outcomes).toEqual(["fail"]);
    expect(controller.hasTimer()).toBe(true);

    // Tick suivant après intervalle — réussi, sans empilement ni multi-timers
    await vi.advanceTimersByTimeAsync(LIVE_POLL_FAST_MS);
    await Promise.resolve();
    await Promise.resolve();
    expect(tickIndex).toBe(2);
    expect(outcomes).toEqual(["fail", "ok"]);
    expect(controller.isInFlight()).toBe(false);
    expect(maxConcurrent).toBe(1);
    expect(controller.hasTimer()).toBe(true);

    controller.stop();
    expect(controller.hasTimer()).toBe(false);
    const afterStop = tickIndex;
    await vi.advanceTimersByTimeAsync(LIVE_POLL_FAST_MS * 3);
    expect(tickIndex).toBe(afterStop);
  });
});

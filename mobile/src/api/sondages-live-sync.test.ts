import { describe, expect, it } from "vitest";
import {
  isLiveSnapshotRegression,
  livePollIntervalMs,
  resolveLivePollMode,
  shouldApplySurveyFetch,
  shouldClearCollectiveResults,
  shouldShowSyncDegraded,
  LIVE_POLL_FAST_MS,
  LIVE_POLL_SLOW_MS,
  LIVE_SYNC_FAIL_THRESHOLD,
} from "@/api/sondages-live-sync";

describe("sondages-live-sync", () => {
  it("polling rapide seulement si En direct modifiable", () => {
    expect(resolveLivePollMode({ modeEnDirect: true, modifiable: true })).toBe(
      "fast"
    );
    expect(resolveLivePollMode({ modeEnDirect: true, modifiable: false })).toBe(
      "slow"
    );
    expect(resolveLivePollMode({ modeEnDirect: false, modifiable: true })).toBe(
      "off"
    );
    expect(resolveLivePollMode(null)).toBe("off");
  });

  it("intervalles fast/slow", () => {
    expect(livePollIntervalMs("fast")).toBe(LIVE_POLL_FAST_MS);
    expect(livePollIntervalMs("slow")).toBe(LIVE_POLL_SLOW_MS);
    expect(livePollIntervalMs("off")).toBe(0);
  });

  it("ignore les réponses obsolètes (génération)", () => {
    expect(shouldApplySurveyFetch(3, 3)).toBe(true);
    expect(shouldApplySurveyFetch(2, 3)).toBe(false);
  });

  it("vide les collectifs si plus publiés", () => {
    expect(shouldClearCollectiveResults({ resultatsCollectifsPublies: true })).toBe(
      false
    );
    expect(
      shouldClearCollectiveResults({ resultatsCollectifsPublies: false })
    ).toBe(true);
  });

  it("signale sync dégradée après seuil d’échecs", () => {
    expect(shouldShowSyncDegraded(LIVE_SYNC_FAIL_THRESHOLD - 1)).toBe(false);
    expect(shouldShowSyncDegraded(LIVE_SYNC_FAIL_THRESHOLD)).toBe(true);
  });

  it("détecte une régression live (CorrigeRevele → Ouverte)", () => {
    const prev = [
      { id: "q1", liveEtat: "CorrigeRevele" },
      { id: "q2", liveEtat: "Ouverte" },
    ];
    const older = [
      { id: "q1", liveEtat: "Ouverte" },
      { id: "q2", liveEtat: "EnAttente" },
    ];
    expect(isLiveSnapshotRegression(prev, older)).toBe(true);
    expect(isLiveSnapshotRegression(older, prev)).toBe(false);
  });
});

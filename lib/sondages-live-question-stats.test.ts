import { describe, expect, it } from "vitest";
import {
  computeLiveQuestionStats,
  countDistinctRespondentsForQuestion,
} from "@/lib/sondages-live-question-stats";

describe("sondages-live-question-stats", () => {
  it("compte les adhérents distincts (pas les items multiples)", () => {
    expect(
      countDistinctRespondentsForQuestion([
        { adherentId: "a" },
        { adherentId: "a" },
        { adherentId: "b" },
      ])
    ).toBe(2);
  });

  it("modification de réponse ne double pas le dénominateur", () => {
    expect(countDistinctRespondentsForQuestion([{ adherentId: "x" }])).toBe(1);
  });

  it("dénominateur nul", () => {
    const s = computeLiveQuestionStats(0, 0);
    expect(s.percent).toBeNull();
    expect(s.percentLabel).toBe("—");
  });

  it("format pourcentage français", () => {
    const s = computeLiveQuestionStats(24, 38);
    expect(s.percent).toBe(63.2);
    expect(s.percentLabel).toBe("63,2 %");
  });
});
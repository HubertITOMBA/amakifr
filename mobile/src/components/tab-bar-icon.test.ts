import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = join(__dirname);

describe("tab-bar-icon — A-bis taille visuelle stable", () => {
  it("compense fontScale SymbolView dans un viewport overflow hidden", () => {
    const source = readFileSync(join(srcDir, "tab-bar-icon.tsx"), "utf8");
    expect(source).toMatch(/tabBarIconCounterScale/);
    expect(source).toMatch(/overflow:\s*["']hidden["']/);
    expect(source).toMatch(/fontScale/);
    expect(source).toMatch(/TAB_BAR_ICON_SIZE/);
  });
});

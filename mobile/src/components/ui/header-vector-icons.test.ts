import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcDir = dirname(fileURLToPath(import.meta.url));

describe("header-vector-icons — indépendance fontScale", () => {
  const source = readFileSync(join(srcDir, "header-vector-icons.tsx"), "utf8");

  it("chevron et roue en primitives View, sans SymbolView", () => {
    expect(source).toMatch(/export function HeaderBackChevronIcon/);
    expect(source).toMatch(/export function HeaderSettingsGearIcon/);
    expect(source).not.toMatch(/SymbolView|expo-symbols/);
    expect(source).not.toMatch(/allowFontScaling|maxFontSizeMultiplier|Text\b/);
  });
});

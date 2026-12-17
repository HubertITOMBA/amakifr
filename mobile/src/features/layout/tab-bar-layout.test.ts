import { describe, expect, it } from "vitest";
import {
  TAB_BAR_BASE_CONTENT_HEIGHT,
  TAB_BAR_HOME_DISC,
  TAB_BAR_ICON_SLOT,
  TAB_BAR_MIN_TOUCH_DP,
  normalizeTabBarFontScale,
  tabBarContentHeight,
  tabBarHomeIconBoxSize,
  tabBarHomeIconLift,
  tabBarIconCounterScale,
  tabBarTotalHeight,
} from "./tab-bar-layout";

describe("tab-bar-layout — A54-01 / A54-03 / A-bis", () => {
  it("police habituelle : hauteur ≥ base, slot icône fixe", () => {
    expect(tabBarContentHeight(1)).toBeGreaterThanOrEqual(
      TAB_BAR_BASE_CONTENT_HEIGHT
    );
    expect(TAB_BAR_ICON_SLOT).toBeGreaterThanOrEqual(TAB_BAR_MIN_TOUCH_DP);
    expect(tabBarTotalHeight(1, 24)).toBe(tabBarContentHeight(1) + 24);
  });

  it("grand texte : hauteur croît via les libellés, pas via l’icône", () => {
    const normal = tabBarContentHeight(1);
    const large = tabBarContentHeight(1.3);
    const max = tabBarContentHeight(2);
    expect(large).toBeGreaterThan(normal);
    expect(max).toBeGreaterThan(large);
  });

  it("A-bis : disque Accueil fixe, sans lift négatif", () => {
    expect(tabBarHomeIconBoxSize(1)).toBe(TAB_BAR_HOME_DISC);
    expect(tabBarHomeIconBoxSize(2)).toBe(TAB_BAR_HOME_DISC);
    expect(TAB_BAR_HOME_DISC).toBeLessThanOrEqual(TAB_BAR_ICON_SLOT);
    expect(tabBarHomeIconLift(1)).toBe(0);
    expect(tabBarHomeIconLift(2)).toBe(0);
  });

  it("A-bis : contre-scale SymbolView = 1/fontScale", () => {
    expect(tabBarIconCounterScale(1)).toBe(1);
    expect(tabBarIconCounterScale(2)).toBe(0.5);
    expect(normalizeTabBarFontScale(Number.NaN)).toBe(1);
  });
});

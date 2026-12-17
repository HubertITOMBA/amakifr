import { SymbolView } from "expo-symbols";
import { StyleSheet, View, type ColorValue } from "react-native";
import { AmakiColors } from "@/constants/theme";
import {
  TAB_BAR_ICON_SIZE,
  normalizeTabBarFontScale,
  tabBarIconCounterScale,
} from "@/features/layout/tab-bar-layout";

type TabIconName = "home" | "cotisations" | "notifications" | "profil";

const SYMBOLS = {
  home: { ios: "house.fill", android: "home", web: "home" },
  cotisations: {
    ios: "creditcard.fill",
    android: "payments",
    web: "payments",
  },
  notifications: {
    ios: "bell.fill",
    android: "notifications",
    web: "notifications",
  },
  profil: { ios: "person.fill", android: "person", web: "person" },
} as const;

type Props = {
  name: TabIconName;
  color: ColorValue;
  /** Facteur système — sert uniquement à stabiliser la taille visuelle SymbolView. */
  fontScale?: number;
};

/**
 * Icône de tab — taille visuelle fixe (indépendante du fontScale).
 * Sur Android, SymbolView suit le fontScale : compensation locale par scale inverse
 * dans un viewport `overflow: hidden` (A54-01 / lot A-bis).
 */
export function TabBarIcon({ name, color, fontScale = 1 }: Props) {
  const fs = normalizeTabBarFontScale(fontScale);
  const counter = tabBarIconCounterScale(fs);
  const tint =
    typeof color === "string" ? color : AmakiColors.primary;

  return (
    <View
      style={styles.viewport}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ transform: [{ scale: counter }] }}>
        <SymbolView
          name={SYMBOLS[name]}
          size={TAB_BAR_ICON_SIZE}
          tintColor={tint}
          weight="medium"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    width: TAB_BAR_ICON_SIZE,
    height: TAB_BAR_ICON_SIZE,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});

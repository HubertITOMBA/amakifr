import { StyleSheet, View, type ColorValue } from "react-native";

type IconProps = {
  /** Taille visuelle stable (dp), indépendante du fontScale. */
  size?: number;
  color?: ColorValue;
};

/**
 * Chevron retour (◀) en primitives View — pas de police d’icônes.
 * Dimensions stables sous grands caractères Android.
 */
export function HeaderBackChevronIcon({
  size = 22,
  color = "#ffffff",
}: IconProps) {
  const stroke = Math.max(2, size * 0.12);
  const arm = size * 0.42;

  return (
    <View
      style={[styles.box, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={{
          width: arm,
          height: arm,
          borderLeftWidth: stroke,
          borderBottomWidth: stroke,
          borderColor: color,
          borderRadius: 1,
          transform: [{ rotate: "45deg" }, { translateX: size * 0.06 }],
        }}
      />
    </View>
  );
}

/**
 * Roue dentée simplifiée en primitives View — indépendante du fontScale.
 */
export function HeaderSettingsGearIcon({
  size = 22,
  color = "#ffffff",
}: IconProps) {
  const outer = size * 0.58;
  const hole = size * 0.22;
  const toothW = Math.max(2, size * 0.14);
  const toothH = size * 0.26;
  const radius = outer * 0.52;
  const angles = [0, 45, 90, 135, 180, 225, 270, 315];

  return (
    <View
      style={[styles.box, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {angles.map((deg) => (
        <View
          key={deg}
          style={{
            position: "absolute",
            left: (size - toothW) / 2,
            top: (size - toothH) / 2,
            width: toothW,
            height: toothH,
            borderRadius: toothW / 2,
            backgroundColor: color,
            transform: [{ rotate: `${deg}deg` }, { translateY: -radius }],
          }}
        />
      ))}
      <View
        style={{
          position: "absolute",
          left: (size - outer) / 2,
          top: (size - outer) / 2,
          width: outer,
          height: outer,
          borderRadius: outer / 2,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: (size - hole) / 2,
          top: (size - hole) / 2,
          width: hole,
          height: hole,
          borderRadius: hole / 2,
          backgroundColor: "rgba(15, 23, 42, 0.55)",
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    justifyContent: "center",
  },
});

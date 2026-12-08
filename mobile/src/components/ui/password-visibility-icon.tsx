import { StyleSheet, View, type ColorValue } from "react-native";

type Props = {
  /** `true` = mot de passe visible (icône œil barré). */
  passwordVisible: boolean;
  /** Taille visuelle stable (dp), indépendante du fontScale. */
  size?: number;
  color?: ColorValue;
};

/**
 * Pictogramme œil ouvert / barré en primitives View (pas de police d’icônes).
 * Dimensions stables sous grands caractères Android.
 */
export function PasswordVisibilityIcon({
  passwordVisible,
  size = 22,
  color = "#475569",
}: Props) {
  const stroke = Math.max(1.5, size * 0.09);
  const eyeW = size * 0.92;
  const eyeH = size * 0.55;
  const iris = size * 0.36;
  const pupil = size * 0.18;
  const highlight = size * 0.08;

  return (
    <View
      style={[styles.box, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/** Contour amande (sclère). */}
      <View
        style={[
          styles.layer,
          {
            width: eyeW,
            height: eyeH,
            borderRadius: eyeH,
            borderWidth: stroke,
            borderColor: color,
            backgroundColor: "transparent",
          },
        ]}
      />
      {/** Iris. */}
      <View
        style={[
          styles.layer,
          {
            width: iris,
            height: iris,
            borderRadius: iris / 2,
            backgroundColor: color,
            opacity: 0.92,
          },
        ]}
      />
      {/** Pupille. */}
      <View
        style={[
          styles.layer,
          {
            width: pupil,
            height: pupil,
            borderRadius: pupil / 2,
            backgroundColor: "#0f172a",
          },
        ]}
      />
      {/** Reflet. */}
      <View
        style={[
          styles.layer,
          {
            width: highlight,
            height: highlight,
            borderRadius: highlight / 2,
            backgroundColor: "#ffffff",
            transform: [
              { translateX: -iris * 0.18 },
              { translateY: -iris * 0.18 },
            ],
          },
        ]}
      />
      {passwordVisible ? (
        <View
          style={[
            styles.slash,
            {
              width: size * 1.15,
              height: stroke,
              backgroundColor: color,
              borderRadius: stroke,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    justifyContent: "center",
  },
  layer: {
    position: "absolute",
  },
  slash: {
    position: "absolute",
    transform: [{ rotate: "-32deg" }],
  },
});

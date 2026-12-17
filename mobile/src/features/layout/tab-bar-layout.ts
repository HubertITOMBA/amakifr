/**
 * Métriques de la barre d’onglets (Lot A / A54-01·03, ajustement A-bis).
 * Pictogrammes : taille visuelle fixe (indépendante du fontScale).
 * Libellés : scaling système conservé ; hauteur de barre suit le texte.
 */

export const TAB_BAR_BASE_CONTENT_HEIGHT = 72;
export const TAB_BAR_ICON_SIZE = 24;
/** Emplacement icône uniforme (hit ≥ 48, alignement des 4 onglets). */
export const TAB_BAR_ICON_SLOT = 48;
/** Disque Accueil — contenu dans le slot, sans lift négatif. */
export const TAB_BAR_HOME_DISC = 40;
export const TAB_BAR_MIN_TOUCH_DP = 48;
export const TAB_BAR_LABEL_FONT_SIZE = 11;
export const TAB_BAR_PAD_TOP = 6;
export const TAB_BAR_MIN_BOTTOM_INSET = 8;
export const TAB_BAR_ICON_LABEL_GAP = 4;

/**
 * Normalise le facteur de police système (≥ 1).
 *
 * @param fontScale - `useWindowDimensions().fontScale`
 */
export function normalizeTabBarFontScale(fontScale: number): number {
  return typeof fontScale === "number" && Number.isFinite(fontScale)
    ? Math.max(1, fontScale)
    : 1;
}

/**
 * Facteur inverse pour annuler le scaling Android de SymbolView
 * tout en gardant une taille visuelle nominale fixe.
 *
 * @param fontScale - facteur système
 */
export function tabBarIconCounterScale(fontScale: number): number {
  const fs = normalizeTabBarFontScale(fontScale);
  return 1 / fs;
}

/**
 * Hauteur de contenu hors safe-area basse.
 * Slot icône fixe ; seul le bloc libellé (1–2 lignes) croît avec fontScale.
 *
 * @param fontScale - facteur système
 */
export function tabBarContentHeight(fontScale: number): number {
  const fs = normalizeTabBarFontScale(fontScale);
  const labelLine = Math.ceil(TAB_BAR_LABEL_FONT_SIZE * 1.3 * fs);
  const labelLines = fs <= 1.05 ? 1 : 2;
  const labelBlock = labelLine * labelLines;
  return Math.max(
    TAB_BAR_BASE_CONTENT_HEIGHT,
    TAB_BAR_PAD_TOP +
      TAB_BAR_ICON_SLOT +
      TAB_BAR_ICON_LABEL_GAP +
      labelBlock
  );
}

/**
 * Hauteur totale de la tab bar (contenu + inset bas).
 *
 * @param fontScale - facteur système
 * @param safeBottom - `useSafeAreaInsets().bottom`
 */
export function tabBarTotalHeight(
  fontScale: number,
  safeBottom: number
): number {
  const bottom = Math.max(0, safeBottom);
  return (
    tabBarContentHeight(fontScale) +
    Math.max(bottom, TAB_BAR_MIN_BOTTOM_INSET)
  );
}

/**
 * Côté du disque Accueil (fixe, ≤ slot, sans chevauchement libellé).
 *
 * @param _fontScale - conservé pour compatibilité d’appel
 */
export function tabBarHomeIconBoxSize(_fontScale: number = 1): number {
  return TAB_BAR_HOME_DISC;
}

/**
 * Plus de lift négatif (cause du chevauchement Accueil / libellé).
 *
 * @param _fontScale - conservé pour compatibilité d’appel
 */
export function tabBarHomeIconLift(_fontScale: number = 1): number {
  return 0;
}

/**
 * Modèle UI connexion — sans secrets, testable hors RN.
 * Insets header : tokens mutualisés (`gradient-header-model`).
 */

import {
  HEADER_CONTENT_GAP,
  HEADER_STATUS_INSET_FLOOR,
  HEADER_VISUAL_BODY_LOGIN,
  headerContentPaddingTop,
  headerMinHeight,
  resolveHeaderStatusInset,
} from "@/features/layout/gradient-header-model";

/** Taille visuelle unique logo marque (login + WelcomeCard). */
export const AMAKI_BRAND_LOGO_SIZE = 168;

/**
 * Glyph compact dans l’en-tête login (clavier ouvert ou grands caractères).
 * Même asset que le grand logo ; taille seule réduite.
 */
export const AMAKI_BRAND_LOGO_SIZE_COMPACT = 40;

/** Cadre blanc login — padding autour du glyph 168 (ne réduit pas la taille). */
export const LOGIN_LOGO_FRAME_PADDING = 10;

/** Padding cadre logo en mode compact. */
export const LOGIN_LOGO_FRAME_PADDING_COMPACT = 4;

/** Rayon du cadre logo login. */
export const LOGIN_LOGO_FRAME_RADIUS = 16;

/**
 * Écart positif bandeau → grand logo (présentation habituelle).
 * Pas de marge négative : le sous-titre « Espace adhérent » ne doit pas
 * être masqué par le logo, quelle que soit la taille de police.
 * Non utilisé en mode compact (pas de grand logo).
 */
export const LOGIN_LOGO_WRAP_MARGIN_TOP = 12;

/**
 * Corps visuel bandeau compact (logo + titre + sous-titre), hors inset.
 * Inclut la place du sous-titre « Espace adhérent » (conservé en compact).
 */
export const LOGIN_HEADER_VISUAL_BODY_COMPACT = 72;

/** Zone tactile minimale (œil, paramètres) — accessibilité Android. */
export const LOGIN_HIT_SIZE = 48;

/**
 * Taille visuelle nominale du pictogramme œil (dp) — pictogramme View, pas SymbolView.
 * Indépendante du fontScale.
 */
export const LOGIN_EYE_ICON_VISUAL_SIZE = 22;

/**
 * Seuil fontScale à partir duquel la présentation compacte s’active
 * même clavier fermé (sans plafonner la police).
 */
export const LOGIN_COMPACT_FONT_SCALE_THRESHOLD = 1.3;

/** Placeholder e-mail court (évite la troncature aux grands caractères). */
export const LOGIN_EMAIL_PLACEHOLDER = "Votre e-mail";

/** Marge basse additionnelle du ScrollView quand le clavier est ouvert. */
export const LOGIN_KEYBOARD_SCROLL_EXTRA = 48;

/**
 * Plancher de padding bas (dp) au-dessus de la barre système Android
 * lorsque `safe-area` bottom est nul ou trop faible (edge-to-edge).
 */
export const LOGIN_BOTTOM_SAFE_FLOOR = 48;

/** Padding bas de coque sous le sous-titre (police normale). */
export const LOGIN_SHELL_PADDING_BOTTOM = 16;

/**
 * Indique si l’écran login doit utiliser la présentation compacte.
 *
 * Compact si le clavier est ouvert **ou** si le fontScale système
 * atteint le seuil (espace vertical insuffisant pour le grand logo).
 *
 * @param options.keyboardVisible - Clavier logiciel ouvert
 * @param options.fontScale - Facteur de police système
 */
export function isLoginLayoutCompact(options: {
  keyboardVisible: boolean;
  fontScale: number;
}): boolean {
  if (options.keyboardVisible === true) return true;
  return (
    normalizeFontScale(options.fontScale) >= LOGIN_COMPACT_FONT_SCALE_THRESHOLD
  );
}

/**
 * Alias historique — compact uniquement selon le clavier.
 * Préférer `isLoginLayoutCompact` pour la disposition réelle.
 *
 * @param keyboardVisible - Clavier logiciel ouvert
 */
export function isLoginKeyboardCompact(keyboardVisible: boolean): boolean {
  return keyboardVisible === true;
}

/**
 * Corps visuel du bandeau login selon présentation et facteur de police.
 * Agrandit la coque pour les grands caractères sans plafonner la police.
 *
 * @param compact - Présentation compacte
 * @param fontScale - `PixelRatio` / `useWindowDimensions().fontScale` (≥ 1)
 */
export function loginHeaderVisualBody(
  compact: boolean,
  fontScale: number = 1
): number {
  const base = compact
    ? LOGIN_HEADER_VISUAL_BODY_COMPACT
    : HEADER_VISUAL_BODY_LOGIN;
  const scale = normalizeFontScale(fontScale);
  /** Marge pour titre + sous-titre qui grossissent avec Android. */
  const extra = Math.ceil((scale - 1) * (compact ? 48 : 52));
  return base + extra;
}

/**
 * Taille du glyph logo login selon la présentation.
 *
 * @param compact - Présentation compacte
 */
export function loginBrandLogoSize(compact: boolean): number {
  return compact ? AMAKI_BRAND_LOGO_SIZE_COMPACT : AMAKI_BRAND_LOGO_SIZE;
}

/**
 * Normalise un facteur de police système (≥ 1).
 *
 * @param fontScale - facteur Android / iOS
 */
export function normalizeFontScale(fontScale: number): number {
  return typeof fontScale === "number" && Number.isFinite(fontScale)
    ? Math.max(1, fontScale)
    : 1;
}

/**
 * Marge haut du grand logo (présentation habituelle uniquement).
 * Toujours ≥ 0 — aucun chevauchement artificiel avec le sous-titre.
 * En compact le grand logo n’est pas monté — cette valeur n’est pas appliquée.
 *
 * @param _fontScale - conservé pour compatibilité d’appel ; ignoré
 */
export function loginLogoWrapMarginTop(_fontScale: number = 1): number {
  return LOGIN_LOGO_WRAP_MARGIN_TOP;
}

/**
 * Padding bas de la coque dégradé sous titre / sous-titre.
 * En présentation normale : réserve l’air sous le sous-titre sans tirer le logo dessus.
 *
 * @param compact - présentation compacte
 * @param fontScale - facteur de police système
 */
export function loginShellPaddingBottom(
  compact: boolean,
  fontScale: number = 1
): number {
  if (compact) return 10;
  const scale = normalizeFontScale(fontScale);
  return LOGIN_SHELL_PADDING_BOTTOM + Math.ceil((scale - 1) * 10);
}

/**
 * Taille visuelle du pictogramme œil (View primitives) — fixe, sans compensation
 * fontScale (plus de SymbolView / police d’icônes).
 *
 * @param _fontScale - conservé pour compatibilité d’appel ; ignoré
 */
export function loginEyeIconVisualSize(_fontScale: number = 1): number {
  return LOGIN_EYE_ICON_VISUAL_SIZE;
}

/**
 * Padding bas du contenu scrollable (safe area + plancher nav + marge clavier).
 * Ne double pas l’inset : `max(safe, floor, minPad)` une seule fois.
 * Ne compense PAS la hauteur IME Android (voir `loginAndroidKeyboardFormInset`).
 *
 * @param safeBottom - inset bas
 * @param keyboardVisible - clavier ouvert
 * @param minPad - plancher de padding demandé par l’écran
 */
export function loginScrollPaddingBottom(
  safeBottom: number,
  keyboardVisible: boolean,
  minPad: number
): number {
  const base = Math.max(0, safeBottom, LOGIN_BOTTOM_SAFE_FLOOR, minPad);
  return keyboardVisible ? base + LOGIN_KEYBOARD_SCROLL_EXTRA : base;
}

/**
 * Inset bas de la coque formulaire sous Android lorsque `adjustResize`
 * ne réduit pas la fenêtre React (status bar translucide / edge-to-edge).
 * iOS : 0 (KeyboardAvoidingView). Si la fenêtre a déjà rétréci : 0
 * (évite la double compensation).
 *
 * @param options.platform - `Platform.OS`
 * @param options.keyboardHeight - hauteur IME (`endCoordinates.height`)
 * @param options.windowAlreadyResized - true si windowH a baissé avec le clavier
 */
export function loginAndroidKeyboardFormInset(options: {
  platform: string;
  keyboardHeight: number;
  windowAlreadyResized?: boolean;
}): number {
  if (options.platform !== "android") return 0;
  if (options.windowAlreadyResized === true) return 0;
  const h = options.keyboardHeight;
  if (typeof h !== "number" || !Number.isFinite(h) || h <= 0) return 0;
  return Math.round(h);
}

/**
 * Indique si la hauteur de fenêtre a déjà été réduite par le système
 * (adjustResize effectif) entre repos et clavier ouvert.
 *
 * @param windowHeightAtRest - hauteur hors clavier
 * @param windowHeightNow - hauteur courante
 * @param threshold - delta minimal (dp) pour considérer un resize
 */
export function loginWindowAlreadyResizedForKeyboard(
  windowHeightAtRest: number,
  windowHeightNow: number,
  threshold: number = 40
): boolean {
  if (
    typeof windowHeightAtRest !== "number" ||
    typeof windowHeightNow !== "number" ||
    !Number.isFinite(windowHeightAtRest) ||
    !Number.isFinite(windowHeightNow)
  ) {
    return false;
  }
  return windowHeightAtRest - windowHeightNow >= threshold;
}

/** Ombre cadre logo — iOS. */
export const LOGIN_LOGO_SHADOW = {
  shadowColor: "#0f172a",
  shadowOpacity: 0.16,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 6 },
} as const;

/** Ombre cadre logo — Android. */
export const LOGIN_LOGO_ELEVATION = 8;

/** @see HEADER_CONTENT_GAP */
export const LOGIN_HEADER_CONTENT_GAP = HEADER_CONTENT_GAP;

/** @see HEADER_VISUAL_BODY_LOGIN */
export const LOGIN_HEADER_VISUAL_BODY = HEADER_VISUAL_BODY_LOGIN;

/** @see HEADER_STATUS_INSET_FLOOR */
export const LOGIN_HEADER_STATUS_INSET_FLOOR = HEADER_STATUS_INSET_FLOOR;

/**
 * @see resolveHeaderStatusInset
 */
export function resolveLoginStatusInset(
  safeAreaTop: number,
  statusBarHeight: number | null | undefined
): number {
  return resolveHeaderStatusInset(safeAreaTop, statusBarHeight);
}

/**
 * @see headerContentPaddingTop
 */
export function loginHeaderContentPaddingTop(statusInset: number): number {
  return headerContentPaddingTop(statusInset);
}

/**
 * @see headerMinHeight
 */
export function loginHeaderMinHeight(statusInset: number): number {
  return headerMinHeight(statusInset, LOGIN_HEADER_VISUAL_BODY);
}

/** Mot de passe masqué au démarrage. */
export const INITIAL_PASSWORD_VISIBLE = false;

/**
 * Bascule affichage du mot de passe (ne touche pas à la valeur).
 */
export function nextPasswordVisible(currentlyVisible: boolean): boolean {
  return !currentlyVisible;
}

/**
 * Label accessibilité du bouton œil.
 */
export function passwordVisibilityToggleLabel(visible: boolean): string {
  return visible ? "Masquer le mot de passe" : "Afficher le mot de passe";
}

/**
 * Route mobile « mot de passe oublié » (parcours natif Expo, API S0/S1).
 */
export const MOBILE_FORGOT_PASSWORD_ROUTE: string = "/forgot-password";

/**
 * Affiche le lien seulement si une route mobile réelle est déclarée.
 */
export function shouldShowForgotPasswordLink(
  route: string | null = MOBILE_FORGOT_PASSWORD_ROUTE
): boolean {
  return typeof route === "string" && route.trim().length > 0;
}

/** Messages d’erreur login — libellés stables, accessibles (alert). */
export const LOGIN_ERROR_INVALID_CREDENTIALS = "Identifiants incorrects";
export const LOGIN_ERROR_RATE_LIMITED =
  "Trop de tentatives de connexion. Réessayez plus tard.";
export const LOGIN_ERROR_NETWORK =
  "Serveur indisponible. Vérifiez votre connexion.";
export const LOGIN_ERROR_SESSION_EXPIRED =
  "Session expirée. Reconnectez-vous.";
export const LOGIN_ERROR_GENERIC = "Connexion impossible";

type LoginErrorLike = {
  status?: number;
  code?: string;
  message?: string;
};

/**
 * Détermine si une valeur ressemble à une erreur API client.
 * Évite d’importer `ApiClientError` ici (modèle testable hors RN).
 * Exige status numérique + code string (un `Error` générique ne suffit pas).
 */
function isLoginErrorLike(error: unknown): error is LoginErrorLike {
  if (typeof error !== "object" || error === null) return false;
  const e = error as LoginErrorLike;
  return typeof e.status === "number" && typeof e.code === "string";
}

/**
 * Mappe une erreur de connexion vers un message utilisateur français stable.
 *
 * Couvre : identifiants incorrects, rate-limit, réseau, session expirée.
 *
 * @param error - Erreur levée par `signIn` / `loginRequest`
 * @returns Message affichable sous le formulaire (role=alert)
 */
export function mapLoginErrorToMessage(error: unknown): string {
  if (!isLoginErrorLike(error)) {
    return LOGIN_ERROR_GENERIC;
  }

  const status = typeof error.status === "number" ? error.status : undefined;
  const code = typeof error.code === "string" ? error.code : "";
  const message = typeof error.message === "string" ? error.message : "";

  if (status === 429 || code === "RATE_LIMITED") {
    return LOGIN_ERROR_RATE_LIMITED;
  }

  if (status === 0 || code === "NETWORK_ERROR") {
    return LOGIN_ERROR_NETWORK;
  }

  const sessionExpired =
    /session expirée/i.test(message) ||
    (code === "UNAUTHENTICATED" && /expir/i.test(message));

  if (sessionExpired) {
    return LOGIN_ERROR_SESSION_EXPIRED;
  }

  if (status === 401 || code === "UNAUTHENTICATED") {
    return LOGIN_ERROR_INVALID_CREDENTIALS;
  }

  if (message.trim().length > 0) {
    return message;
  }

  return LOGIN_ERROR_GENERIC;
}

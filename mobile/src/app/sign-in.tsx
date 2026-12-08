import { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import amakiLogo from "@/assets/images/amaki-logo-full.png";
import { useAuth } from "@/auth/auth-context";
import { ApiClientError } from "@/api/types";
import {
  AmakiGradientShell,
  AmakiHeaderIconButton,
} from "@/components/layout/amaki-gradient-header";
import { HeaderSettingsGearIcon } from "@/components/ui/header-vector-icons";
import { PasswordVisibilityIcon } from "@/components/ui/password-visibility-icon";
import { PrimaryButton } from "@/components/ui/primary-button";
import { navigateToForgotPassword } from "@/features/auth/password-reset-flow";
import { consumePendingLoginBanner } from "@/features/auth/password-reset-model";
import {
  AMAKI_BRAND_LOGO_SIZE,
  INITIAL_PASSWORD_VISIBLE,
  LOGIN_EMAIL_PLACEHOLDER,
  LOGIN_EYE_ICON_VISUAL_SIZE,
  LOGIN_HIT_SIZE,
  LOGIN_LOGO_ELEVATION,
  LOGIN_LOGO_FRAME_PADDING,
  LOGIN_LOGO_FRAME_PADDING_COMPACT,
  LOGIN_LOGO_FRAME_RADIUS,
  LOGIN_LOGO_SHADOW,
  MOBILE_FORGOT_PASSWORD_ROUTE,
  isLoginLayoutCompact,
  loginAndroidKeyboardFormInset,
  loginBrandLogoSize,
  loginHeaderContentPaddingTop,
  loginHeaderVisualBody,
  loginLogoWrapMarginTop,
  loginScrollPaddingBottom,
  loginShellPaddingBottom,
  loginWindowAlreadyResizedForKeyboard,
  nextPasswordVisible,
  passwordVisibilityToggleLabel,
  resolveLoginStatusInset,
  shouldShowForgotPasswordLink,
} from "@/features/auth/sign-in-model";
import {
  AmakiColors,
  AmakiRadius,
  AmakiSpacing,
  AmakiTypography,
} from "@/constants/theme";

/** Conserve le clavier lors des taps gérés par les enfants du ScrollView. */
const LOGIN_KEYBOARD_SHOULD_PERSIST_TAPS = "handled" as const;

/**
 * Ouvre le menu DEV Expo — no-op hors client de développement.
 * Réservé à `__DEV__` (bouton absent en production).
 */
function openLoginDevMenu() {
  if (!__DEV__) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const devMenu = require("expo-dev-menu") as { openMenu?: () => void };
    if (typeof devMenu.openMenu === "function") {
      devMenu.openMenu();
    }
  } catch {
    /* Module absent hors client DEV. */
  }
}

/**
 * Connexion email / mot de passe — dégradé aligné sur l’accueil.
 * Action, validation et session inchangées.
 *
 * Structure :
 * - Bandeau + logo hors ScrollView.
 * - Formulaire seul dans le ScrollView.
 * - Compact si clavier ouvert OU grands caractères.
 * - Android : inset bas = hauteur IME si adjustResize n’a pas réduit la fenêtre.
 */
export default function SignInScreen() {
  const { signIn } = useAuth();
  const insets = useSafeAreaInsets();
  const { fontScale, height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const passwordRef = useRef<TextInput>(null);
  const windowHeightAtRestRef = useRef(windowHeight);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(
    INITIAL_PASSWORD_VISIBLE
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const compact = isLoginLayoutCompact({ keyboardVisible, fontScale });
  const windowAlreadyResized = loginWindowAlreadyResizedForKeyboard(
    windowHeightAtRestRef.current,
    windowHeight
  );
  const androidFormInset = loginAndroidKeyboardFormInset({
    platform: Platform.OS,
    keyboardHeight,
    windowAlreadyResized,
  });

  useEffect(() => {
    if (Platform.OS === "android") {
      RNStatusBar.setTranslucent(true);
      RNStatusBar.setBackgroundColor("transparent");
      RNStatusBar.setBarStyle("light-content");
    }
  }, []);

  /** Ré-applique à chaque focus (le Stack peut réinitialiser la status bar). */
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === "android") {
        RNStatusBar.setTranslucent(true);
        RNStatusBar.setBackgroundColor("transparent");
        RNStatusBar.setBarStyle("light-content");
      }
      const banner = consumePendingLoginBanner();
      if (banner) {
        setSuccessBanner(banner);
        setError(null);
      }
    }, [])
  );

  /**
   * Écoute clavier — bascule présentation compacte + hauteur IME Android.
   * iOS : KeyboardAvoidingView. Android : inset formulaire si pas de resize.
   */
  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(showEvent, (e) => {
      const kbH =
        e?.endCoordinates && typeof e.endCoordinates.height === "number"
          ? Math.round(e.endCoordinates.height)
          : 0;
      setKeyboardHeight(kbH);
      setKeyboardVisible(true);
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      setKeyboardVisible(false);
      windowHeightAtRestRef.current = windowHeight;
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, [windowHeight]);

  async function onSubmit() {
    setError(null);
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Adresse e-mail invalide");
      return;
    }
    if (!password) {
      setError("Mot de passe requis");
      return;
    }

    setLoading(true);
    try {
      await signIn(trimmed, password);
      setPassword("");
    } catch (e) {
      setPassword("");
      if (e instanceof ApiClientError) {
        if (e.status === 429) {
          setError("Trop de tentatives. Réessayez plus tard.");
        } else {
          setError(e.message);
        }
      } else {
        setError("Connexion impossible");
      }
    } finally {
      setLoading(false);
    }
  }

  /**
   * Amène le bas du formulaire (bouton Connexion) dans la zone visible.
   */
  function scrollFormTowardSubmit() {
    requestAnimationFrame(() => {
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 50);
    });
  }

  const sidePad = Math.max(insets.left, insets.right, 0);
  const statusInset = resolveLoginStatusInset(
    insets.top,
    Platform.OS === "android" ? RNStatusBar.currentHeight : null
  );
  const headerPadTop = loginHeaderContentPaddingTop(statusInset);
  const visualBody = loginHeaderVisualBody(compact, fontScale);
  const logoSize = loginBrandLogoSize(compact);
  const logoGap = loginLogoWrapMarginTop(fontScale);
  const shellPadBottom = loginShellPaddingBottom(compact, fontScale);
  const scrollPadBottom = loginScrollPaddingBottom(
    insets.bottom,
    keyboardVisible,
    AmakiSpacing.lg
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {/**
       * Bandeau + logo hors ScrollView : textes jamais derrière la barre d’état.
       */}
      <View style={[styles.hero, compact && styles.heroCompact]}>
        <AmakiGradientShell
          statusInset={statusInset}
          visualBody={visualBody}
          shellPaddingBottom={shellPadBottom}
        >
          <View style={[styles.headerRow, { paddingTop: headerPadTop }]}>
            <View style={styles.headerSide}>
              {compact ? (
                <View style={styles.logoFrameCompact}>
                  <Image
                    source={amakiLogo}
                    style={{ width: logoSize, height: logoSize }}
                    accessibilityLabel="AMAKI France"
                    alt="AMAKI France"
                    contentFit="contain"
                  />
                </View>
              ) : (
                <View style={styles.headerSideSpacer} />
              )}
            </View>

            <View style={styles.headerCenter}>
              <Text
                style={styles.brand}
                numberOfLines={3}
                accessibilityRole="header"
              >
                AMAKI France
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                Espace adhérent
              </Text>
            </View>

            <View style={[styles.headerSide, styles.headerSideEnd]}>
              {__DEV__ ? (
                <AmakiHeaderIconButton
                  accessibilityLabel="Menu développement"
                  onPress={openLoginDevMenu}
                >
                  <HeaderSettingsGearIcon size={22} color="#ffffff" />
                </AmakiHeaderIconButton>
              ) : (
                <View style={styles.headerSideSpacer} />
              )}
            </View>
          </View>
        </AmakiGradientShell>

        {!compact ? (
          <View style={[styles.logoWrap, { marginTop: logoGap }]}>
            <View style={styles.logoFrame}>
              <Image
                source={amakiLogo}
                style={styles.logo}
                accessibilityLabel="AMAKI France"
                alt="AMAKI France"
                contentFit="contain"
              />
            </View>
          </View>
        ) : null}
      </View>

      {/**
       * Coque formulaire : sous Android, marginBottom = keyboardH si
       * adjustResize n’a pas réduit windowH (edge-to-edge / status translucide).
       */}
      <View
        style={[
          styles.flex,
          androidFormInset > 0 ? { marginBottom: androidFormInset } : null,
        ]}
      >
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={[
              styles.scroll,
              {
                paddingBottom: scrollPadBottom,
                paddingLeft: AmakiSpacing.lg + sidePad,
                paddingRight: AmakiSpacing.lg + sidePad,
              },
            ]}
            keyboardShouldPersistTaps={LOGIN_KEYBOARD_SHOULD_PERSIST_TAPS}
            keyboardDismissMode="none"
            scrollEnabled
            bounces={false}
            alwaysBounceVertical={false}
            overScrollMode="always"
            contentInsetAdjustmentBehavior="never"
          >
            <View style={[styles.card, compact && styles.cardCompact]}>
              <Text style={styles.fieldLabel}>E-mail</Text>
              <TextInput
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                value={email}
                onChangeText={setEmail}
                editable={!loading}
                placeholder={LOGIN_EMAIL_PLACEHOLDER}
                placeholderTextColor={AmakiColors.textMuted}
                accessibilityLabel="E-mail"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => passwordRef.current?.focus()}
              />

              <Text style={styles.fieldLabel}>Mot de passe</Text>
              <View style={styles.passwordBlock}>
                <View style={styles.passwordField}>
                  <TextInput
                    ref={passwordRef}
                    style={styles.passwordInput}
                    secureTextEntry={!passwordVisible}
                    textContentType="password"
                    autoComplete="password"
                    value={password}
                    onChangeText={setPassword}
                    editable={!loading}
                    placeholder="••••••••"
                    placeholderTextColor={AmakiColors.textMuted}
                    accessibilityLabel="Mot de passe"
                    returnKeyType="go"
                    onSubmitEditing={() => {
                      void onSubmit();
                    }}
                    onFocus={() => scrollFormTowardSubmit()}
                  />
                </View>
                <Pressable
                  onPress={() =>
                    setPasswordVisible((v) => nextPasswordVisible(v))
                  }
                  accessibilityRole="button"
                  accessibilityLabel={passwordVisibilityToggleLabel(
                    passwordVisible
                  )}
                  style={({ pressed }) => [
                    styles.eyeBtn,
                    pressed && styles.eyeBtnPressed,
                  ]}
                >
                  <View style={styles.eyeGlyphBox} pointerEvents="none">
                    <PasswordVisibilityIcon
                      passwordVisible={passwordVisible}
                      size={LOGIN_EYE_ICON_VISUAL_SIZE}
                      color={AmakiColors.textSecondary}
                    />
                  </View>
                </Pressable>
              </View>

              {successBanner ? (
                <Text
                  style={styles.success}
                  accessibilityRole="text"
                  accessibilityLiveRegion="polite"
                >
                  {successBanner}
                </Text>
              ) : null}

              {error ? (
                <Text
                  style={styles.error}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                >
                  {error}
                </Text>
              ) : null}

              {shouldShowForgotPasswordLink() ? (
                <Pressable
                  onPress={() => {
                    setSuccessBanner(null);
                    navigateToForgotPassword(
                      (href) => router.push(href as Href),
                      MOBILE_FORGOT_PASSWORD_ROUTE
                    );
                  }}
                  accessibilityRole="link"
                  accessibilityLabel="Mot de passe oublié ?"
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.forgotBtn,
                    pressed && styles.forgotBtnPressed,
                  ]}
                >
                  <Text style={styles.forgotText}>Mot de passe oublié ?</Text>
                </Pressable>
              ) : null}

              <PrimaryButton
                label="Connexion"
                loading={loading}
                onPress={onSubmit}
                style={styles.submit}
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: AmakiColors.background,
  },
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingTop: 0,
  },
  hero: {
    marginTop: 0,
    marginBottom: AmakiSpacing.sm,
    zIndex: 2,
  },
  heroCompact: {
    marginBottom: AmakiSpacing.xs,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: AmakiSpacing.md,
    paddingBottom: AmakiSpacing.xs,
    gap: AmakiSpacing.sm,
  },
  headerSide: {
    width: LOGIN_HIT_SIZE,
    minWidth: LOGIN_HIT_SIZE,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headerSideEnd: {
    alignItems: "flex-end",
  },
  headerSideSpacer: {
    width: LOGIN_HIT_SIZE,
    height: LOGIN_HIT_SIZE,
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  brand: {
    ...AmakiTypography.title,
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 0.6,
    textAlign: "center",
    textShadowColor: "rgba(0,0,0,0.35)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  subtitle: {
    ...AmakiTypography.caption,
    color: "rgba(255,255,255,0.92)",
    textAlign: "center",
    marginTop: AmakiSpacing.xs,
    fontWeight: "600",
  },
  logoWrap: {
    alignItems: "center",
    zIndex: 10,
  },
  logoFrame: {
    padding: LOGIN_LOGO_FRAME_PADDING,
    borderRadius: LOGIN_LOGO_FRAME_RADIUS,
    backgroundColor: AmakiColors.surface,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    ...LOGIN_LOGO_SHADOW,
    elevation: LOGIN_LOGO_ELEVATION,
  },
  logoFrameCompact: {
    padding: LOGIN_LOGO_FRAME_PADDING_COMPACT,
    borderRadius: AmakiRadius.sm,
    backgroundColor: AmakiColors.surface,
    borderWidth: 1,
    borderColor: AmakiColors.border,
  },
  logo: {
    width: AMAKI_BRAND_LOGO_SIZE,
    height: AMAKI_BRAND_LOGO_SIZE,
  },
  card: {
    backgroundColor: AmakiColors.surface,
    borderRadius: AmakiRadius.lg,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    padding: AmakiSpacing.lg,
    marginTop: AmakiSpacing.md,
    marginBottom: AmakiSpacing.sm,
    shadowColor: "#0f172a",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  cardCompact: {
    marginTop: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.sm,
  },
  fieldLabel: {
    ...AmakiTypography.label,
    color: AmakiColors.textSecondary,
    marginBottom: AmakiSpacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: AmakiColors.border,
    borderRadius: AmakiRadius.sm,
    paddingHorizontal: AmakiSpacing.md,
    paddingVertical: AmakiSpacing.md,
    marginBottom: AmakiSpacing.md,
    fontSize: 16,
    color: AmakiColors.text,
    backgroundColor: AmakiColors.surfaceMuted,
    minHeight: LOGIN_HIT_SIZE,
  },
  passwordBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.md,
  },
  passwordField: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    borderRadius: AmakiRadius.sm,
    backgroundColor: AmakiColors.surfaceMuted,
    minHeight: LOGIN_HIT_SIZE,
    justifyContent: "center",
  },
  passwordInput: {
    width: "100%",
    paddingHorizontal: AmakiSpacing.md,
    paddingVertical: AmakiSpacing.md,
    fontSize: 16,
    color: AmakiColors.text,
    minHeight: LOGIN_HIT_SIZE,
  },
  eyeBtn: {
    width: LOGIN_HIT_SIZE,
    height: LOGIN_HIT_SIZE,
    minWidth: LOGIN_HIT_SIZE,
    minHeight: LOGIN_HIT_SIZE,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: AmakiRadius.sm,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    backgroundColor: AmakiColors.surfaceMuted,
  },
  eyeGlyphBox: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  eyeBtnPressed: {
    opacity: 0.7,
  },
  error: {
    ...AmakiTypography.caption,
    color: AmakiColors.danger,
    marginBottom: AmakiSpacing.md,
    fontWeight: "600",
  },
  success: {
    ...AmakiTypography.caption,
    color: AmakiColors.success,
    marginBottom: AmakiSpacing.md,
    fontWeight: "700",
  },
  forgotBtn: {
    alignSelf: "flex-end",
    minHeight: LOGIN_HIT_SIZE,
    justifyContent: "center",
    marginBottom: AmakiSpacing.sm,
    paddingHorizontal: AmakiSpacing.xs,
  },
  forgotBtnPressed: {
    opacity: 0.7,
  },
  forgotText: {
    ...AmakiTypography.caption,
    color: AmakiColors.primary,
    fontWeight: "600",
  },
  submit: {
    marginTop: AmakiSpacing.xs,
  },
});

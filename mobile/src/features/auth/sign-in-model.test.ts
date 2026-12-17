import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AMAKI_BRAND_LOGO_SIZE,
  AMAKI_BRAND_LOGO_SIZE_COMPACT,
  INITIAL_PASSWORD_VISIBLE,
  LOGIN_BOTTOM_SAFE_FLOOR,
  LOGIN_COMPACT_FONT_SCALE_THRESHOLD,
  LOGIN_EMAIL_PLACEHOLDER,
  LOGIN_EYE_ICON_VISUAL_SIZE,
  LOGIN_HEADER_CONTENT_GAP,
  LOGIN_HEADER_STATUS_INSET_FLOOR,
  LOGIN_HEADER_VISUAL_BODY,
  LOGIN_HEADER_VISUAL_BODY_COMPACT,
  LOGIN_ERROR_GENERIC,
  LOGIN_ERROR_INVALID_CREDENTIALS,
  LOGIN_ERROR_NETWORK,
  LOGIN_ERROR_RATE_LIMITED,
  LOGIN_ERROR_SESSION_EXPIRED,
  LOGIN_HIT_SIZE,
  LOGIN_KEYBOARD_SCROLL_EXTRA,
  LOGIN_LOGO_ELEVATION,
  LOGIN_LOGO_FRAME_PADDING,
  LOGIN_LOGO_FRAME_PADDING_COMPACT,
  LOGIN_LOGO_FRAME_RADIUS,
  LOGIN_LOGO_SHADOW,
  LOGIN_LOGO_WRAP_MARGIN_TOP,
  MOBILE_FORGOT_PASSWORD_ROUTE,
  isLoginKeyboardCompact,
  isLoginLayoutCompact,
  loginAndroidKeyboardFormInset,
  loginBrandLogoSize,
  loginEyeIconVisualSize,
  loginHeaderContentPaddingTop,
  loginHeaderMinHeight,
  loginHeaderVisualBody,
  loginLogoWrapMarginTop,
  loginScrollPaddingBottom,
  loginShellPaddingBottom,
  loginWindowAlreadyResizedForKeyboard,
  mapLoginErrorToMessage,
  nextPasswordVisible,
  passwordVisibilityToggleLabel,
  resolveLoginStatusInset,
  shouldShowForgotPasswordLink,
} from "@/features/auth/sign-in-model";
import { ApiClientError } from "@/api/types";

const srcDir = dirname(fileURLToPath(import.meta.url));

describe("visibilité mot de passe", () => {
  it("masqué par défaut", () => {
    expect(INITIAL_PASSWORD_VISIBLE).toBe(false);
  });

  it("œil affiche puis remasque", () => {
    expect(nextPasswordVisible(false)).toBe(true);
    expect(nextPasswordVisible(true)).toBe(false);
  });

  it("ne modifie pas une valeur de mot de passe (bascule indépendante)", () => {
    const password = "secret-test-value";
    let visible = INITIAL_PASSWORD_VISIBLE;
    visible = nextPasswordVisible(visible);
    expect(password).toBe("secret-test-value");
    visible = nextPasswordVisible(visible);
    expect(password).toBe("secret-test-value");
    expect(visible).toBe(false);
  });

  it("labels accessibles", () => {
    expect(passwordVisibilityToggleLabel(false)).toBe(
      "Afficher le mot de passe"
    );
    expect(passwordVisibilityToggleLabel(true)).toBe(
      "Masquer le mot de passe"
    );
  });
});

describe("mot de passe oublié — audit mobile", () => {
  it("route mobile déclarée → lien affiché", () => {
    expect(MOBILE_FORGOT_PASSWORD_ROUTE).toBe("/forgot-password");
    expect(shouldShowForgotPasswordLink()).toBe(true);
    expect(shouldShowForgotPasswordLink(null)).toBe(false);
  });

  it("écran Expo forgot-password présent", () => {
    const appDir = join(srcDir, "../../app");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...walk(p));
        else out.push(p);
      }
      return out;
    };
    const files = walk(appDir).map((f) => f.toLowerCase());
    expect(files.some((f) => f.endsWith("forgot-password.tsx"))).toBe(true);
  });

  it("champ e-mail sans placeholder d’exemple", () => {
    const src = readFileSync(join(srcDir, "../../app/forgot-password.tsx"), "utf8");
    expect(src).not.toMatch(/vous@exemple\.com/);
    expect(src).not.toMatch(/placeholder="[^"]*@/);
    expect(src).toMatch(/accessibilityLabel="E-mail"/);
  });

  it("titre Mot de passe oublié multiligne sans troncature forcée", () => {
    const src = readFileSync(join(srcDir, "../../app/forgot-password.tsx"), "utf8");
    expect(src).toMatch(/titleNumberOfLines=\{2\}/);
    expect(src).toMatch(/headerVisualBodyForMultilineTitle/);
    expect(src).toMatch(/visualBody=\{headerVisualBody\}/);
    expect(src).not.toMatch(/allowFontScaling=\{false\}/);
    expect(src).not.toMatch(/maxFontSizeMultiplier/);
    expect(src).not.toMatch(/ellipsizeMode/);
  });

  it("forgot-password : inset Android + dismissMode none (même mécanisme login)", () => {
    const src = readFileSync(join(srcDir, "../../app/forgot-password.tsx"), "utf8");
    expect(src).toMatch(/loginAndroidKeyboardFormInset/);
    expect(src).toMatch(/loginWindowAlreadyResizedForKeyboard/);
    expect(src).toMatch(/loginScrollPaddingBottom/);
    expect(src).toMatch(/marginBottom:\s*androidFormInset/);
    expect(src).toMatch(/keyboardDismissMode="none"/);
    expect(src).toMatch(/keyboardShouldPersistTaps="handled"/);
    expect(src).toMatch(/Keyboard\.addListener/);
    expect(src).not.toMatch(/Keyboard\.dismiss\(/);
    expect(src).not.toMatch(/\[login-a11y\]/);
  });
});

describe("logo marque 168×168 partagé", () => {
  it("constante commune = 168", () => {
    expect(AMAKI_BRAND_LOGO_SIZE).toBe(168);
  });

  it("cadre login : padding / rayon / ombre / écart positif", () => {
    expect(LOGIN_LOGO_FRAME_PADDING).toBe(10);
    expect(LOGIN_LOGO_FRAME_RADIUS).toBe(16);
    expect(LOGIN_LOGO_WRAP_MARGIN_TOP).toBe(12);
    expect(LOGIN_LOGO_WRAP_MARGIN_TOP).toBeGreaterThanOrEqual(0);
    expect(LOGIN_LOGO_ELEVATION).toBe(8);
    expect(LOGIN_LOGO_SHADOW).toEqual({
      shadowColor: "#0f172a",
      shadowOpacity: 0.16,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
    });
  });

  it("sign-in : cadre + glyph 168 contain ; WelcomeCard partage la taille", () => {
    const signIn = readFileSync(join(srcDir, "../../app/sign-in.tsx"), "utf8");
    const welcome = readFileSync(
      join(srcDir, "../../components/home/welcome-card.tsx"),
      "utf8"
    );
    expect(signIn).toMatch(/amaki-logo-full\.png/);
    expect(welcome).toMatch(/amaki-logo-full\.png/);
    expect(signIn).toMatch(/AMAKI_BRAND_LOGO_SIZE/);
    expect(welcome).toMatch(/AMAKI_BRAND_LOGO_SIZE/);
    expect(signIn).toMatch(/contentFit="contain"/);
    expect(signIn).toMatch(/logoFrame/);
    expect(signIn).toMatch(/LOGIN_LOGO_FRAME_PADDING/);
    expect(signIn).toMatch(/LOGIN_LOGO_ELEVATION/);
    expect(signIn).toMatch(
      /logo:\s*\{[^}]*width:\s*AMAKI_BRAND_LOGO_SIZE,\s*height:\s*AMAKI_BRAND_LOGO_SIZE/
    );
  });
});

describe("LoginPage — header edge-to-edge + texte sous safe area", () => {
  const source = readFileSync(join(srcDir, "../../app/sign-in.tsx"), "utf8");

  it("padding texte = statusInset + gap ; hauteur = corps + inset", () => {
    expect(LOGIN_HEADER_CONTENT_GAP).toBe(16);
    expect(LOGIN_HEADER_VISUAL_BODY).toBe(96);
    expect(LOGIN_HEADER_STATUS_INSET_FLOOR).toBe(28);
    expect(resolveLoginStatusInset(0, 36)).toBe(36);
    expect(resolveLoginStatusInset(48, 24)).toBe(48);
    expect(resolveLoginStatusInset(0, null)).toBe(28);
    expect(loginHeaderContentPaddingTop(28)).toBe(44);
    expect(loginHeaderContentPaddingTop(36)).toBe(52);
    expect(loginHeaderMinHeight(28)).toBe(124);
    expect(loginHeaderMinHeight(36)).toBe(132);
  });

  it("pas de SafeAreaView ; inset sur headerRow ; dégradé à y=0", () => {
    expect(source).not.toMatch(/import\s*\{[^}]*SafeAreaView/);
    expect(source).not.toMatch(/<SafeAreaView\b/);
    expect(source).not.toMatch(/marginTop:\s*-statusInset/);
    expect(source).not.toMatch(/marginTop:\s*-\s*insets\.top/);
    expect(source).toMatch(/resolveLoginStatusInset/);
    expect(source).toMatch(/loginHeaderContentPaddingTop/);
    expect(source).toMatch(/AmakiGradientShell/);
    expect(source).toMatch(/loginHeaderVisualBody/);
    expect(source).toMatch(/paddingTop:\s*headerPadTop/);
    expect(source).toMatch(/headerRow/);
    const scrollBlock = source.match(/scroll:\s*\{[^}]+\}/)?.[0] ?? "";
    expect(scrollBlock).toMatch(/paddingTop:\s*0/);
  });

  it("StatusBar light + translucide Android (écran + Stack)", () => {
    expect(source).toMatch(/StatusBar style="light"/);
    expect(source).toMatch(/setTranslucent\(true\)/);
    expect(source).toMatch(/setBackgroundColor\("transparent"\)/);
    const rootLayout = readFileSync(
      join(srcDir, "../../app/_layout.tsx"),
      "utf8"
    );
    expect(rootLayout).toMatch(/name="sign-in"/);
    expect(rootLayout).toMatch(/statusBarTranslucent:\s*true/);
    expect(rootLayout).toMatch(/statusBarBackgroundColor:\s*"transparent"/);
    expect(rootLayout).toMatch(/statusBarStyle:\s*"light"/);
  });

  it("bandeau hors ScrollView (textes ne défilent pas sous la barre d’état)", () => {
    const heroJsx = source.indexOf(
      "styles.hero, compact && styles.heroCompact"
    );
    const scrollJsx = source.search(/<ScrollView[\s\n]/);
    expect(heroJsx).toBeGreaterThan(-1);
    expect(scrollJsx).toBeGreaterThan(-1);
    expect(heroJsx).toBeLessThan(scrollJsx);
    expect(source).toMatch(/Espace adhérent/);
  });
});

describe("login — présentation compacte adaptative", () => {
  it("compact si clavier ouvert ou fontScale ≥ seuil", () => {
    expect(LOGIN_COMPACT_FONT_SCALE_THRESHOLD).toBe(1.3);
    expect(
      isLoginLayoutCompact({ keyboardVisible: false, fontScale: 1 })
    ).toBe(false);
    expect(
      isLoginLayoutCompact({ keyboardVisible: true, fontScale: 1 })
    ).toBe(true);
    expect(
      isLoginLayoutCompact({ keyboardVisible: false, fontScale: 1.3 })
    ).toBe(true);
    expect(
      isLoginLayoutCompact({ keyboardVisible: false, fontScale: 2 })
    ).toBe(true);
    expect(isLoginKeyboardCompact(false)).toBe(false);
    expect(isLoginKeyboardCompact(true)).toBe(true);
  });

  it("conserve le grand logo / bandeau fermé ; compact ouvert", () => {
    expect(loginBrandLogoSize(false)).toBe(AMAKI_BRAND_LOGO_SIZE);
    expect(loginBrandLogoSize(true)).toBe(AMAKI_BRAND_LOGO_SIZE_COMPACT);
    expect(AMAKI_BRAND_LOGO_SIZE_COMPACT).toBe(40);
    expect(LOGIN_LOGO_FRAME_PADDING_COMPACT).toBe(4);
    expect(loginHeaderVisualBody(false)).toBe(LOGIN_HEADER_VISUAL_BODY);
    expect(loginHeaderVisualBody(true)).toBe(LOGIN_HEADER_VISUAL_BODY_COMPACT);
    expect(LOGIN_HEADER_VISUAL_BODY_COMPACT).toBe(72);
    expect(LOGIN_HEADER_VISUAL_BODY_COMPACT).toBeLessThan(
      LOGIN_HEADER_VISUAL_BODY
    );
  });

  it("agrandit le bandeau avec fontScale sans plafonner la police", () => {
    expect(loginHeaderVisualBody(false, 2)).toBeGreaterThan(
      loginHeaderVisualBody(false, 1)
    );
    expect(loginHeaderVisualBody(true, 2)).toBeGreaterThan(
      loginHeaderVisualBody(true, 1)
    );
  });

  it("ajoute une marge de scroll lorsque le clavier est ouvert", () => {
    expect(LOGIN_KEYBOARD_SCROLL_EXTRA).toBe(48);
    expect(LOGIN_BOTTOM_SAFE_FLOOR).toBe(48);
    expect(loginScrollPaddingBottom(0, false, 16)).toBe(LOGIN_BOTTOM_SAFE_FLOOR);
    expect(loginScrollPaddingBottom(10, true, 16)).toBe(
      LOGIN_BOTTOM_SAFE_FLOOR + LOGIN_KEYBOARD_SCROLL_EXTRA
    );
    expect(loginScrollPaddingBottom(64, false, 16)).toBe(64);
  });

  it("compense la hauteur IME Android sans double resize", () => {
    expect(
      loginAndroidKeyboardFormInset({
        platform: "android",
        keyboardHeight: 279,
        windowAlreadyResized: false,
      })
    ).toBe(279);
    expect(
      loginAndroidKeyboardFormInset({
        platform: "android",
        keyboardHeight: 279,
        windowAlreadyResized: true,
      })
    ).toBe(0);
    expect(
      loginAndroidKeyboardFormInset({
        platform: "ios",
        keyboardHeight: 279,
      })
    ).toBe(0);
    expect(
      loginAndroidKeyboardFormInset({
        platform: "android",
        keyboardHeight: 0,
      })
    ).toBe(0);
    expect(loginWindowAlreadyResizedForKeyboard(734, 734)).toBe(false);
    expect(loginWindowAlreadyResizedForKeyboard(734, 450)).toBe(true);
  });

  it("écart logo / sous-titre toujours non négatif", () => {
    expect(loginLogoWrapMarginTop(1)).toBe(LOGIN_LOGO_WRAP_MARGIN_TOP);
    expect(loginLogoWrapMarginTop(1.3)).toBe(LOGIN_LOGO_WRAP_MARGIN_TOP);
    expect(loginLogoWrapMarginTop(2)).toBeGreaterThanOrEqual(0);
    expect(loginShellPaddingBottom(true, 1)).toBe(10);
    expect(loginShellPaddingBottom(false, 2)).toBeGreaterThanOrEqual(
      loginShellPaddingBottom(false, 1)
    );
  });

  it("œil : taille visuelle fixe (indépendante du fontScale)", () => {
    expect(LOGIN_EYE_ICON_VISUAL_SIZE).toBe(22);
    expect(loginEyeIconVisualSize(1)).toBe(22);
    expect(loginEyeIconVisualSize(2)).toBe(22);
    expect(loginEyeIconVisualSize(3)).toBe(22);
    expect(loginEyeIconVisualSize(2)).toBeLessThan(LOGIN_HIT_SIZE);
  });
});

describe("login — accessibilité grands caractères", () => {
  const source = readFileSync(join(srcDir, "../../app/sign-in.tsx"), "utf8");
  const eyeIcon = readFileSync(
    join(srcDir, "../../components/ui/password-visibility-icon.tsx"),
    "utf8"
  );

  it("placeholder e-mail court + œil View hors bordure + cible 48 dp", () => {
    expect(LOGIN_EMAIL_PLACEHOLDER).toBe("Votre e-mail");
    expect(LOGIN_HIT_SIZE).toBe(48);
    expect(source).toMatch(/LOGIN_EMAIL_PLACEHOLDER/);
    expect(source).toMatch(/LOGIN_HIT_SIZE/);
    expect(source).toMatch(/passwordBlock/);
    expect(source).toMatch(/PasswordVisibilityIcon/);
    expect(source).toMatch(/eyeGlyphBox/);
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
    expect(source).not.toMatch(/maxFontSizeMultiplier/);
    expect(source).not.toMatch(/visibility_off|eye\.slash|eye\.fill/);
    expect(eyeIcon).toMatch(/PasswordVisibilityIcon/);
    expect(eyeIcon).not.toMatch(/SymbolView/);
  });

  it("roue dentée View réservée au DEV, indépendante du fontScale", () => {
    expect(source).toMatch(/__DEV__/);
    expect(source).toMatch(/openLoginDevMenu|expo-dev-menu/);
    expect(source).toMatch(/Menu développement/);
    expect(source).toMatch(/HeaderSettingsGearIcon/);
    expect(source).not.toMatch(/gearshape\.fill|SymbolView/);
    expect(source).toMatch(/numberOfLines=\{3\}/);
    expect(source).toMatch(/headerSide/);
    expect(source).toMatch(/headerCenter/);
  });

  it("ne ferme pas le clavier au défilement ; pas de Keyboard.dismiss", () => {
    expect(source).toMatch(/keyboardDismissMode="none"/);
    expect(source).not.toMatch(/keyboardDismissMode="on-drag"/);
    expect(source).not.toMatch(/Keyboard\.dismiss\(/);
  });

  it("sous-titre conservé aussi en présentation compacte", () => {
    expect(source).toMatch(/Espace adhérent/);
    expect(source).not.toMatch(/\{!compact \? \([\s\S]*Espace adhérent/);
  });
});

describe("écran sign-in — garde-fous", () => {
  const source = readFileSync(join(srcDir, "../../app/sign-in.tsx"), "utf8");

  it("utilise secureTextEntry dynamiquement (masqué par défaut)", () => {
    expect(source).toMatch(/secureTextEntry=\{!passwordVisible\}/);
    expect(source).toMatch(/INITIAL_PASSWORD_VISIBLE/);
    expect(source).toMatch(/nextPasswordVisible/);
  });

  it("conserve signIn(email, password) — action inchangée", () => {
    expect(source).toMatch(/await signIn\(trimmed,\s*password\)/);
  });

  it("mappe les erreurs via mapLoginErrorToMessage (messages persistants)", () => {
    expect(source).toMatch(/mapLoginErrorToMessage/);
    expect(source).toMatch(/setError\(mapLoginErrorToMessage\(e\)\)/);
    expect(source).toMatch(/if \(loading\) return/);
  });

  it("conserve l’alerte accessible pour les erreurs", () => {
    expect(source).toMatch(/accessibilityRole="alert"/);
    expect(source).toMatch(/accessibilityLiveRegion="polite"/);
  });

  it("ne journalise pas le mot de passe ni l’e-mail ; a11y probe retirée", () => {
    expect(source).not.toMatch(/console\.(log|debug|info|warn|error)\([^)]*password/);
    expect(source).not.toMatch(/console\.(log|debug|info)\(\s*password\s*\)/);
    expect(source).not.toMatch(/console\.(log|debug|info|warn|error)\([^)]*email/);
    expect(source).not.toMatch(/\[login-a11y\]/);
    expect(source).not.toMatch(/logLoginA11y/);
    expect(source).not.toMatch(/login-a11y-instrumentation/);
    expect(source).not.toMatch(/js-blurTextInput/);
    expect(source).not.toMatch(/layout-probe/);
    expect(source).not.toMatch(/TextInput\.State/);
  });

  it("lien mot de passe oublié vers la route déclarée", () => {
    expect(source).toMatch(/Mot de passe oublié \?/);
    expect(source).toMatch(/MOBILE_FORGOT_PASSWORD_ROUTE/);
    expect(shouldShowForgotPasswordLink()).toBe(true);
  });

  it("réutilise la coque dégradé partagée (PNG via AmakiGradientShell)", () => {
    expect(source).toMatch(/AmakiGradientShell/);
    const shell = readFileSync(
      join(srcDir, "../../components/layout/amaki-gradient-header.tsx"),
      "utf8"
    );
    expect(shell).toMatch(/home-header-gradient\.png/);
  });

  it("conserve compensation clavier et garde-fous layout", () => {
    expect(source).toMatch(/Keyboard\.addListener/);
    expect(source).toMatch(/isLoginLayoutCompact/);
    expect(source).toMatch(/loginHeaderVisualBody/);
    expect(source).toMatch(/headerRow/);
    expect(source).toMatch(/returnKeyType="next"/);
    expect(source).toMatch(/returnKeyType="go"/);
    expect(source).toMatch(/passwordRef\.current\?\.focus/);
    expect(source).toMatch(
      /behavior=\{Platform\.OS === "ios" \? "padding" : undefined\}/
    );
    expect(source).toMatch(
      /keyboardShouldPersistTaps=\{LOGIN_KEYBOARD_SHOULD_PERSIST_TAPS\}/
    );
    expect(source).toMatch(/LOGIN_KEYBOARD_SHOULD_PERSIST_TAPS = "handled"/);
    expect(source).toMatch(/styles\.card,\s*compact && styles\.cardCompact/);
    expect(source).toMatch(/loginScrollPaddingBottom/);
    expect(source).toMatch(/loginLogoWrapMarginTop/);
    expect(source).toMatch(/loginShellPaddingBottom/);
    expect(source).toMatch(/loginAndroidKeyboardFormInset/);
    expect(source).toMatch(/marginBottom:\s*androidFormInset/);
    expect(source).toMatch(/keyboardDismissMode="none"/);
    expect(source).toMatch(/scrollEnabled/);
    expect(source).not.toMatch(/onScrollBeginDrag/);
    const onShowBlock =
      source.match(
        /const onShow = Keyboard\.addListener\([\s\S]*?setKeyboardVisible\(true\);/
      )?.[0] ?? "";
    expect(onShowBlock.length).toBeGreaterThan(0);
    expect(onShowBlock).not.toMatch(/scrollToEnd/);
    expect(source).toMatch(/function scrollFormTowardSubmit/);
  });
});

describe("mapLoginErrorToMessage", () => {
  it("identifiants incorrects (401 / UNAUTHENTICATED)", () => {
    expect(
      mapLoginErrorToMessage(
        new ApiClientError(401, "UNAUTHENTICATED", "Identifiants invalides")
      )
    ).toBe(LOGIN_ERROR_INVALID_CREDENTIALS);
  });

  it("trop de tentatives (429)", () => {
    expect(
      mapLoginErrorToMessage(
        new ApiClientError(429, "RATE_LIMITED", "Trop de tentatives")
      )
    ).toBe(LOGIN_ERROR_RATE_LIMITED);
  });

  it("réseau / serveur indisponible", () => {
    expect(
      mapLoginErrorToMessage(
        new ApiClientError(0, "NETWORK_ERROR", "Serveur injoignable")
      )
    ).toBe(LOGIN_ERROR_NETWORK);
  });

  it("session expirée", () => {
    expect(
      mapLoginErrorToMessage(
        new ApiClientError(401, "UNAUTHENTICATED", "Session expirée")
      )
    ).toBe(LOGIN_ERROR_SESSION_EXPIRED);
  });

  it("erreur inconnue → générique", () => {
    expect(mapLoginErrorToMessage(new Error("boom"))).toBe(LOGIN_ERROR_GENERIC);
    expect(mapLoginErrorToMessage(null)).toBe(LOGIN_ERROR_GENERIC);
  });

  it("conserve un message serveur métier (ex. FORBIDDEN)", () => {
    expect(
      mapLoginErrorToMessage(
        new ApiClientError(403, "FORBIDDEN", "Votre compte est désactivé.")
      )
    ).toBe("Votre compte est désactivé.");
  });
});

describe("auth-context — soumission sans démonter sign-in", () => {
  const authSource = readFileSync(
    join(srcDir, "../../auth/auth-context.tsx"),
    "utf8"
  );

  it("ne passe pas status à loading pendant signIn", () => {
    const signInFn =
      authSource.match(
        /const signIn = useCallback\(async[\s\S]*?\}, \[\]\);/
      )?.[0] ?? "";
    expect(signInFn.length).toBeGreaterThan(0);
    expect(signInFn).not.toMatch(/setStatus\(\s*["']loading["']\s*\)/);
    expect(signInFn).toMatch(/setStatus\(\s*["']unauthenticated["']\s*\)/);
    expect(signInFn).toMatch(/setStatus\(\s*["']authenticated["']\s*\)/);
  });

  it("réserve loading au restoreSession initial", () => {
    expect(authSource).toMatch(/useState<AuthStatus>\(\s*["']loading["']\s*\)/);
    expect(authSource).toMatch(/restoreSession/);
  });
});

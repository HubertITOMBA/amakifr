import { buildApiUrl } from "@/config/api";
import {
  ApiClientError,
  type ApiResponse,
  type MobileAuthSessionDto,
} from "@/api/types";
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  saveTokens,
} from "@/auth/token-storage";
import { shouldClearTokensAfterRefreshError } from "@/auth/refresh-error-policy";
import {
  isClientRequestTimeout,
  raceWithTimeout,
  remainingDeadlineMs,
} from "@/api/http-timeouts";

type FetchOptions = {
  method?: string;
  /** JSON serializable, ou FormData (multipart — ne pas JSON.stringify). */
  body?: unknown;
  accessToken?: string | null;
  /** Si true, ne tente pas de refresh sur 401 */
  skipAuthRetry?: boolean;
  accept?: string;
  /**
   * En-têtes additionnels non sensibles (ex. X-Correlation-Id).
   * Propagés aussi sur le retry après refresh (même objet options).
   */
  extraHeaders?: Record<string, string>;
  /** Fetch injectable (ex. expo/fetch pour multipart). Défaut : fetch global. */
  fetchImpl?: typeof fetch;
  /**
   * Timeout (ms) pour **une tentative HTTP** = réception en-têtes + lecture corps.
   * Uniquement si > 0. Sur authenticatedFetch, chaque tentative (avant/après refresh)
   * dispose de son propre budget — pas un plafond unique pour toute l’opération auth.
   */
  timeoutMs?: number;
  /** Signal externe (échéance partagée fetch + corps). */
  abortSignal?: AbortSignal;
};

/**
 * Détecte FormData de façon fiable (Web + React Native / Hermes).
 * `instanceof` seul peut échouer selon le realm / polyfill RN.
 */
export function isFormDataBody(body: unknown): body is FormData {
  if (body == null || typeof body !== "object") return false;
  if (typeof FormData !== "undefined") {
    try {
      if (body instanceof FormData) return true;
    } catch {
      // ignore cross-realm
    }
  }
  if (Object.prototype.toString.call(body) === "[object FormData]") {
    return true;
  }
  // React Native FormData expose getParts()
  const rn = body as { append?: unknown; getParts?: unknown };
  return typeof rn.append === "function" && typeof rn.getParts === "function";
}

let refreshPromise: Promise<MobileAuthSessionDto> | null = null;
/** Invalide les écritures / clear d’une génération de session obsolète. */
let sessionEpoch = 0;
/** Sérialise les mutations SecureStore pour éviter les courses écriture/effacement. */
let tokenOpQueue: Promise<unknown> = Promise.resolve();

/**
 * Enfile une opération sur le stockage de jetons (ordre FIFO).
 */
function enqueueTokenOp<T>(op: () => Promise<T>): Promise<T> {
  const run = tokenOpQueue.then(op, op);
  tokenOpQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Invalide la génération de session locale (logout, révocation, login).
 * N’efface pas encore le stockage — réservé aux clear/login qui suivent.
 */
function bumpSessionEpoch(): number {
  sessionEpoch += 1;
  refreshPromise = null;
  return sessionEpoch;
}

/**
 * Persiste des jetons uniquement si la génération est encore courante.
 *
 * @returns true si la paire a été écrite pour la génération attendue
 */
async function saveTokensForEpoch(
  accessToken: string,
  refreshToken: string,
  expectedEpoch: number
): Promise<boolean> {
  return enqueueTokenOp(async () => {
    if (expectedEpoch !== sessionEpoch) return false;
    await saveTokens(accessToken, refreshToken);
    return expectedEpoch === sessionEpoch;
  });
}

/**
 * Efface les jetons pour une génération donnée (no-op si une plus récente existe).
 */
async function clearTokensForEpoch(expectedEpoch: number): Promise<boolean> {
  return enqueueTokenOp(async () => {
    if (expectedEpoch !== sessionEpoch) return false;
    await clearTokens();
    return true;
  });
}

/**
 * Efface les jetons et invalide tout refresh en cours.
 */
async function clearSessionLocal(): Promise<void> {
  const epoch = bumpSessionEpoch();
  await clearTokensForEpoch(epoch);
}

/**
 * True si l’erreur de refresh appartient encore à la génération courante
 * et justifie un clear local.
 */
function shouldClearForCurrentEpoch(
  error: unknown,
  epochAtStart: number
): boolean {
  if (epochAtStart !== sessionEpoch) return false;
  return shouldClearTokensAfterRefreshError(error);
}

async function parseJson(
  response: Response,
  bodyTimeoutMs?: number,
  onBodyTimeout?: () => void
): Promise<unknown> {
  const text = await raceWithTimeout(
    response.text(),
    bodyTimeoutMs,
    onBodyTimeout
  );
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiClientError(
      response.status,
      "INTERNAL_ERROR",
      "Réponse serveur invalide"
    );
  }
}

/**
 * Parse une réponse JSON API en données typées ou lève ApiClientError.
 *
 * @param bodyTimeoutMs - Délai max restant pour lire le corps (après en-têtes)
 */
async function parseApiJsonResponse<T>(
  response: Response,
  bodyTimeoutMs?: number,
  onBodyTimeout?: () => void
): Promise<T> {
  const json = (await parseJson(
    response,
    bodyTimeoutMs,
    onBodyTimeout
  )) as ApiResponse<T> | null;

  if (!response.ok || !json || json.success === false) {
    const code =
      json && "error" in json && json.error?.code
        ? json.error.code
        : "INTERNAL_ERROR";
    const message =
      json && "error" in json && json.error?.message
        ? json.error.message
        : `Erreur HTTP ${response.status}`;
    throw new ApiClientError(response.status, code, message);
  }

  return json.data as T;
}

function mapFetchError(path: string, error: unknown): never {
  if (error instanceof ApiClientError) {
    throw error;
  }
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    const detail =
      error instanceof Error ? error.message : String(error ?? "unknown");
    // eslint-disable-next-line no-console
    console.warn("[MOBILE_HTTP] request failed", path, detail);
  }
  if (isClientRequestTimeout(error)) {
    throw new ApiClientError(
      0,
      "REQUEST_TIMEOUT",
      "Délai dépassé. Réessayez ou actualisez."
    );
  }
  throw new ApiClientError(
    0,
    "NETWORK_ERROR",
    "Serveur injoignable. Vérifiez EXPO_PUBLIC_API_URL et le réseau."
  );
}

/**
 * Requête HTTP brute vers /api/v1 (sans parsing JSON).
 * Timeout optionnel : couvre la **réception des en-têtes** (AbortController).
 * Pour JSON Sondages, préférer `apiRequest` / `authenticatedFetch` qui
 * prolongent l’échéance jusqu’à la lecture du corps.
 */
export async function fetchApiResponse(
  path: string,
  options: FetchOptions = {}
): Promise<Response> {
  const url = buildApiUrl(path);
  const headers: Record<string, string> = {
    Accept: options.accept ?? "application/json",
  };

  const formData = isFormDataBody(options.body);
  if (options.body !== undefined && !formData) {
    headers["Content-Type"] = "application/json";
  }

  const token = options.accessToken;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (options.extraHeaders) {
    for (const [key, value] of Object.entries(options.extraHeaders)) {
      if (!key || value == null || value === "") continue;
      if (key.toLowerCase() === "authorization") continue;
      headers[key] = value;
    }
  }

  const method =
    options.method ?? (options.body !== undefined ? "POST" : "GET");
  const timeoutMs =
    options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 0;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const ownsController =
    !options.abortSignal &&
    timeoutMs > 0 &&
    typeof AbortController !== "undefined";
  const controller = ownsController
    ? new AbortController()
    : null;
  const signal = options.abortSignal ?? controller?.signal;

  try {
    let body: BodyInit | undefined;
    if (options.body !== undefined) {
      body = formData
        ? (options.body as FormData)
        : JSON.stringify(options.body);
    }
    const doFetch = options.fetchImpl ?? fetch;
    const fetchPromise = doFetch(url, {
      method,
      headers,
      body,
      signal,
    });

    if (ownsController && timeoutMs > 0) {
      return await raceWithTimeout(fetchPromise, timeoutMs, () => {
        try {
          controller?.abort();
        } catch {
          // ignore
        }
      });
    }

    return await fetchPromise;
  } catch (error) {
    return mapFetchError(path, error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Une tentative JSON = fetch + lecture corps sous la même échéance (si timeoutMs).
 */
async function fetchJsonAttempt<T>(
  path: string,
  options: FetchOptions
): Promise<T> {
  const timeoutMs =
    options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 0;
  const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : 0;
  const controller =
    timeoutMs > 0 && typeof AbortController !== "undefined"
      ? new AbortController()
      : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (controller && timeoutMs > 0) {
    timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }, timeoutMs);
  }
  try {
    let response: Response;
    try {
      response = await fetchApiResponse(path, {
        ...options,
        timeoutMs: 0,
        abortSignal: controller?.signal ?? options.abortSignal,
      });
    } catch (error) {
      return mapFetchError(path, error);
    }
    if (deadline > 0 && Date.now() >= deadline) {
      throw new ApiClientError(
        0,
        "REQUEST_TIMEOUT",
        "Délai dépassé. Réessayez ou actualisez."
      );
    }
    const bodyBudget =
      deadline > 0 ? remainingDeadlineMs(deadline) : undefined;
    try {
      return await parseApiJsonResponse<T>(response, bodyBudget, () => {
        try {
          controller?.abort();
        } catch {
          // ignore
        }
      });
    } catch (error) {
      if (error instanceof ApiClientError) throw error;
      return mapFetchError(path, error);
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Appel HTTP bas niveau vers /api/v1 (sans retry auth).
 * Timeout = tentative complète (en-têtes + corps JSON).
 */
export async function apiRequest<T>(
  path: string,
  options: FetchOptions = {}
): Promise<T> {
  return fetchJsonAttempt<T>(path, options);
}

/**
 * Login credentials — ne stocke rien en cas d'échec.
 */
export async function loginRequest(
  email: string,
  password: string
): Promise<MobileAuthSessionDto> {
  // Efface la session locale précédente avant toute écriture
  // (changement de compte ADMIN → MEMBRE, etc.).
  await clearSessionLocal();
  const epoch = sessionEpoch;
  const session = await apiRequest<MobileAuthSessionDto>(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: { email, password },
      skipAuthRetry: true,
    }
  );
  if (epoch !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }
  const saved = await saveTokensForEpoch(
    session.accessToken,
    session.refreshToken,
    epoch
  );
  if (!saved) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }
  return session;
}

/**
 * Rotation refresh — single-flight obligatoire (backend rotatif).
 * clearTokens uniquement si session définitivement invalide (401/403)
 * et si la génération est encore courante.
 */
export async function refreshSession(): Promise<MobileAuthSessionDto> {
  if (refreshPromise) {
    return refreshPromise;
  }

  const epochAtStart = sessionEpoch;

  let flight!: Promise<MobileAuthSessionDto>;
  flight = (async () => {
    const refreshToken = await getRefreshToken();
    // Course SecureStore : re-check avant toute émission.
    if (epochAtStart !== sessionEpoch) {
      throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
    }
    if (!refreshToken) {
      if (epochAtStart === sessionEpoch) {
        await clearSessionLocal();
      }
      throw new ApiClientError(401, "UNAUTHENTICATED", "Session expirée");
    }

    try {
      const session = await apiRequest<MobileAuthSessionDto>(
        "/api/v1/auth/refresh",
        {
          method: "POST",
          body: { refreshToken },
          skipAuthRetry: true,
        }
      );
      // Logout / clear / login pendant le vol : ne pas écrire ni clear.
      if (epochAtStart !== sessionEpoch) {
        throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
      }
      const saved = await saveTokensForEpoch(
        session.accessToken,
        session.refreshToken,
        epochAtStart
      );
      if (!saved) {
        throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
      }
      return session;
    } catch (error) {
      if (shouldClearForCurrentEpoch(error, epochAtStart)) {
        await clearSessionLocal();
      }
      throw error;
    } finally {
      // Ne pas effacer le single-flight d’un refresh plus récent.
      if (refreshPromise === flight) {
        refreshPromise = null;
      }
    }
  })();

  refreshPromise = flight;
  return flight;
}

/** Exposé pour tests : indique si un refresh est en cours. */
export function isRefreshInFlight(): boolean {
  return refreshPromise != null;
}

/** Reset test-only. */
export function __resetRefreshFlightForTests(): void {
  refreshPromise = null;
  sessionEpoch = 0;
  tokenOpQueue = Promise.resolve();
}

/** Epoch courante (tests). */
export function __sessionEpochForTests(): number {
  return sessionEpoch;
}

/**
 * Requête authentifiée brute avec retry unique après refresh sur 401.
 */
export async function authenticatedRequest(
  path: string,
  options: Omit<FetchOptions, "accessToken" | "skipAuthRetry"> = {}
): Promise<Response> {
  const epochAtStart = sessionEpoch;
  const access = await getAccessToken();
  // Après lecture async SecureStore — avant émission.
  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }
  try {
    const response = await fetchApiResponse(path, {
      ...options,
      accessToken: access,
    });
    if (response.status !== 401) {
      return response;
    }
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 401) {
      throw error;
    }
  }

  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  await refreshSession();
  if (epochAtStart !== sessionEpoch) {
    // Nouvelle session (logout/login) : ne pas rejouer la requête A avec les jetons B.
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  const newAccess = await getAccessToken();
  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }
  const retryResponse = await fetchApiResponse(path, {
    ...options,
    accessToken: newAccess,
    skipAuthRetry: true,
  });

  if (retryResponse.status === 401 && epochAtStart === sessionEpoch) {
    await clearSessionLocal();
  }

  return retryResponse;
}

/**
 * Fetch authentifié JSON avec retry unique après refresh sur 401.
 * Pas de refresh sur 403 / 429 / 500.
 * Si refresh échoue (réseau/429/500) : propage sans second refresh.
 *
 * Timeout (`timeoutMs`) : **par tentative HTTP** (fetch + corps), pas pour
 * l’ensemble refresh+retry. Un POST timeout reste **incertain**, jamais un refus métier.
 */
export async function authenticatedFetch<T>(
  path: string,
  options: Omit<FetchOptions, "accessToken" | "skipAuthRetry"> = {}
): Promise<T> {
  const epochAtStart = sessionEpoch;
  const access = await getAccessToken();
  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  try {
    return await fetchJsonAttempt<T>(path, {
      ...options,
      accessToken: access,
    });
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 401) {
      throw error;
    }
  }

  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  await refreshSession();
  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  const newAccess = await getAccessToken();
  if (epochAtStart !== sessionEpoch) {
    throw new ApiClientError(401, "UNAUTHENTICATED", "Session invalidée");
  }

  try {
    return await fetchJsonAttempt<T>(path, {
      ...options,
      accessToken: newAccess,
      skipAuthRetry: true,
    });
  } catch (error) {
    if (
      error instanceof ApiClientError &&
      error.status === 401 &&
      epochAtStart === sessionEpoch
    ) {
      await clearSessionLocal();
    }
    throw error;
  }
}

/**
 * Fetch authentifié binaire (PDF, etc.) avec retry auth identique au JSON.
 */
export async function authenticatedBinaryFetch(
  path: string,
  options: Omit<FetchOptions, "accessToken" | "skipAuthRetry"> = {}
): Promise<ArrayBuffer> {
  const response = await authenticatedRequest(path, {
    ...options,
    accept: options.accept ?? "application/pdf",
  });

  if (!response.ok) {
    const contentType = response.headers.get("Content-Type") ?? "";
    if (contentType.includes("application/json")) {
      await parseApiJsonResponse<unknown>(response);
    }
    throw new ApiClientError(
      response.status,
      "INTERNAL_ERROR",
      `Erreur HTTP ${response.status}`
    );
  }

  return response.arrayBuffer();
}

/**
 * Logout serveur best-effort puis clear local toujours (si génération encore nôtre).
 */
export async function logoutRequest(): Promise<void> {
  const refreshToken = await getRefreshToken();
  const accessToken = await getAccessToken();
  // Invalider immédiatement tout refresh en vol avant l’appel réseau.
  const epoch = bumpSessionEpoch();

  try {
    if (refreshToken || accessToken) {
      await apiRequest("/api/v1/auth/logout", {
        method: "POST",
        body: refreshToken ? { refreshToken } : {},
        accessToken: accessToken,
        skipAuthRetry: true,
      });
    }
  } catch {
    // Réseau absent : on continue le clear local
  } finally {
    await clearTokensForEpoch(epoch);
  }
}

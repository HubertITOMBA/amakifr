/**
 * Timeouts HTTP mobiles (phase 4D).
 *
 * Valeurs de travail retenues :
 * - GET 10 s : lecture détail / listes / poll — libère inFlight sans spinner permanent.
 * - POST 15 s : écriture — au-delà, résultat **incertain** (≠ refus métier).
 *
 * Ce ne sont pas des garanties de synchronisation maximale (réseau / charge serveur).
 */

/** Timeout lecture (GET/HEAD) — ms. */
export const MOBILE_GET_TIMEOUT_MS = 10_000;

/** Timeout écriture (POST/PUT/PATCH/DELETE) — ms. */
export const MOBILE_POST_TIMEOUT_MS = 15_000;

/**
 * Résout le timeout effectif.
 *
 * @param method - Méthode HTTP
 * @param explicitTimeoutMs - Surcharge explicite (>0) ; `0` désactive
 */
export function resolveHttpTimeoutMs(
  method: string | undefined,
  explicitTimeoutMs?: number
): number | undefined {
  if (explicitTimeoutMs === 0) return undefined;
  if (explicitTimeoutMs != null && explicitTimeoutMs > 0) {
    return explicitTimeoutMs;
  }
  const m = (method ?? "GET").toUpperCase();
  if (m === "GET" || m === "HEAD") return MOBILE_GET_TIMEOUT_MS;
  if (
    m === "POST" ||
    m === "PUT" ||
    m === "PATCH" ||
    m === "DELETE"
  ) {
    return MOBILE_POST_TIMEOUT_MS;
  }
  return MOBILE_GET_TIMEOUT_MS;
}

/**
 * True si l’erreur correspond à un timeout client.
 */
export function isClientRequestTimeout(error: unknown): boolean {
  if (error instanceof Error && error.message === "REQUEST_TIMEOUT") return true;
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code: string }).code === "REQUEST_TIMEOUT"
  ) {
    return true;
  }
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    (error as { name: string }).name === "AbortError"
  ) {
    return true;
  }
  return false;
}

/**
 * Course contre un délai — timers toujours nettoyés.
 * Utilisé pour couvrir fetch **et** lecture du corps.
 */
export async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number | undefined,
  onTimeout?: () => void
): Promise<T> {
  if (timeoutMs == null || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          try {
            onTimeout?.();
          } catch {
            // ignore
          }
          reject(new Error("REQUEST_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Ms restantes jusqu’à une échéance absolue (min 1 si encore dans le budget).
 */
export function remainingDeadlineMs(deadlineMs: number): number {
  return Math.max(1, deadlineMs - Date.now());
}

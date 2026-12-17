/**
 * Allowlist stricte pour les tests de concurrence Sondages/Quiz (PostgreSQL).
 *
 * Refus absolu de `amakifr_db` (DEV) et `amakifr` (prod).
 * Aucun fallback vers DATABASE_URL.
 *
 * Lorsque la suite est activée explicitement, la cible doit correspondre
 * exactement aux attentes déclarées (hôte, port, base, rôle) — pas seulement
 * un préfixe de nom de base. Les paramètres d’URL non autorisés sont refusés.
 */

export const SQ_CONCURRENCY_PG_DB_PREFIX = "amakifr_sq_concurrency_test_";

/** Cible dédiée Phase 1C/2 (instance isolée, hors Git). */
export const SQ_CONCURRENCY_P1C_EXPECTED = {
  hostname: "127.0.0.1",
  port: 55432,
  database: "amakifr_sq_concurrency_test_20261213_p1c",
  username: "p1c_quiz_app",
} as const;

/** Schémas d’URL acceptés (postgres / postgresql uniquement). */
const ALLOWED_PROTOCOLS = new Set(["postgres:", "postgresql:"]);

/**
 * Paramètres de requête explicitement autorisés (liste blanche).
 * Vide = aucun query string accepté pour la cible Phase 1C.
 */
export const SQ_CONCURRENCY_ALLOWED_QUERY_KEYS = [] as const;

export type ParsedPgUrl = {
  hostname: string;
  port: number;
  database: string;
  username: string;
  protocol: string;
  searchParams: Record<string, string>;
};

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const FORBIDDEN_DATABASES = new Set(["amakifr_db", "amakifr"]);
/** Ports connus de l'instance PostgreSQL habituelle (refus même si le nom de base passe). */
const FORBIDDEN_PORTS = new Set([5432]);

/**
 * Parse une URL postgres sans exposer le secret (retour sans credentials).
 *
 * @param url - URL PostgreSQL
 * @returns Hostname, port, database, username, protocol, searchParams
 */
export function parsePostgresUrlSafe(url: string): ParsedPgUrl {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error("URL PostgreSQL vide");
  }
  // Refus des schémas inattendus avant normalisation.
  const protoMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (!protoMatch || !ALLOWED_PROTOCOLS.has(`${protoMatch[1].toLowerCase()}:`)) {
    throw new Error("Schéma URL PostgreSQL non autorisé");
  }
  // Refus d’hôtes multiples (virgule) et de chemins ambigus.
  if (trimmed.includes(",")) {
    throw new Error("URL PostgreSQL multi-hôtes refusée");
  }

  const normalized = trimmed.replace(/^postgres(ql)?:/i, "http:");
  let u: URL;
  try {
    u = new URL(normalized);
  } catch {
    throw new Error("URL PostgreSQL invalide");
  }
  const pathParts = (u.pathname || "").replace(/^\//, "").split("/").filter(Boolean);
  if (pathParts.length !== 1) {
    throw new Error("Chemin de base PostgreSQL ambigu ou manquant");
  }
  const database = pathParts[0] || "";
  const port = u.port ? Number(u.port) : 5432;
  if (!u.hostname || !database || !u.username) {
    throw new Error("URL PostgreSQL incomplète (host/database/user requis)");
  }
  if (u.hostname === "0.0.0.0" || u.hostname === "[::]") {
    throw new Error("Hôte PostgreSQL non autorisé");
  }
  try {
    const decodedDb = decodeURIComponent(database);
    if (decodedDb.includes("/") || decodedDb.includes("\\") || decodedDb.includes("\0")) {
      throw new Error("Chemin de base PostgreSQL ambigu ou manquant");
    }
  } catch (e) {
    if (e instanceof Error && /ambigu/.test(e.message)) throw e;
    throw new Error("Encodage de base PostgreSQL invalide");
  }
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error("Port PostgreSQL invalide");
  }
  // Mot de passe vide / userinfo dupliqué : URL() le gère ; refuser hash fragment.
  if (u.hash && u.hash !== "") {
    throw new Error("Fragment URL PostgreSQL refusé");
  }
  const searchParams: Record<string, string> = {};
  u.searchParams.forEach((value, key) => {
    if (Object.prototype.hasOwnProperty.call(searchParams, key)) {
      throw new Error(`Paramètre URL dupliqué refusé: ${key}`);
    }
    searchParams[key] = value;
  });
  return {
    hostname: u.hostname,
    port,
    database: decodeURIComponent(database),
    username: decodeURIComponent(u.username),
    protocol: `${protoMatch[1].toLowerCase()}:`,
    searchParams,
  };
}

/**
 * True si la base est une base jetable de concurrence SQ (préfixe historique).
 *
 * @param database - Nom de base
 */
export function isAllowedSqConcurrencyDatabase(database: string): boolean {
  if (FORBIDDEN_DATABASES.has(database)) return false;
  if (!database.startsWith(SQ_CONCURRENCY_PG_DB_PREFIX)) return false;
  const rest = database.slice(SQ_CONCURRENCY_PG_DB_PREFIX.length);
  return /^\d{8}([_][a-z0-9]+)?$/.test(rest);
}

/**
 * Vérifie que seuls les paramètres de requête autorisés sont présents.
 *
 * @param searchParams - Paramètres parsés
 */
export function assertOnlyAllowedQueryParams(
  searchParams: Record<string, string>
): void {
  const keys = Object.keys(searchParams);
  const allowed = new Set<string>(SQ_CONCURRENCY_ALLOWED_QUERY_KEYS);
  for (const key of keys) {
    if (!allowed.has(key)) {
      throw new Error(`Paramètre URL non autorisé: ${key}`);
    }
  }
}

/**
 * True si l'URL correspond exactement à la cible isolée Phase 1C.
 *
 * @param url - URL PostgreSQL candidate
 */
export function isExactP1cSqConcurrencyTarget(url: string): boolean {
  try {
    const p = parsePostgresUrlSafe(url);
    assertOnlyAllowedQueryParams(p.searchParams);
    const e = SQ_CONCURRENCY_P1C_EXPECTED;
    return (
      p.hostname === e.hostname &&
      p.port === e.port &&
      p.database === e.database &&
      p.username === e.username &&
      !FORBIDDEN_DATABASES.has(p.database) &&
      !FORBIDDEN_PORTS.has(p.port)
    );
  } catch {
    return false;
  }
}

/**
 * True si l'URL cible un hôte local + base concurrence SQ allowlistée (préfixe).
 * Conservé pour les tests négatifs unitaires ; la résolution runtime exige
 * {@link isExactP1cSqConcurrencyTarget}.
 *
 * @param url - URL PostgreSQL candidate
 */
export function isAllowedSqConcurrencyPgTestUrl(url: string): boolean {
  try {
    const p = parsePostgresUrlSafe(url);
    assertOnlyAllowedQueryParams(p.searchParams);
    return (
      LOCAL_HOSTS.has(p.hostname) &&
      isAllowedSqConcurrencyDatabase(p.database) &&
      !FORBIDDEN_DATABASES.has(p.database) &&
      !FORBIDDEN_PORTS.has(p.port)
    );
  } catch {
    return false;
  }
}

/**
 * Résout TEST_DATABASE_URL pour les tests de concurrence SQ.
 * - Exige AMAKI_RUN_SONDAGES_PG_CONCURRENCY=1 côté appelant
 * - Aucun fallback DATABASE_URL
 * - Refus si TEST_DATABASE_URL === DATABASE_URL
 * - Refus amakifr_db / amakifr / port 5432
 * - Exige la cible exacte Phase 1C (hôte, port, base, rôle)
 * - Refus des query params non autorisés / schémas inattendus
 *
 * @param env - Environnement processus
 * @returns URL autorisée
 */
export function resolveAuthorizedSqConcurrencyPgTestUrl(
  env: NodeJS.ProcessEnv = process.env
): string {
  // Variables d’environnement Prisma / libpq susceptibles de détourner la cible.
  const hijackKeys = [
    "PGHOST",
    "PGPORT",
    "PGDATABASE",
    "PGUSER",
    "PGPASSWORD",
    "PGSERVICE",
    "PGHOSTADDR",
    "PGOPTIONS",
    "POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "DIRECT_URL",
  ] as const;
  for (const key of hijackKeys) {
    if (env[key]?.trim()) {
      throw new Error(
        `Variable d'environnement ${key} présente — refus (cible ambiguë)`
      );
    }
  }

  const dedicated = env.TEST_DATABASE_URL?.trim();
  if (!dedicated) {
    throw new Error("TEST_DATABASE_URL absent — tests PG concurrence non autorisés");
  }
  const appUrl = env.DATABASE_URL?.trim();
  if (appUrl && appUrl === dedicated) {
    throw new Error(
      "TEST_DATABASE_URL identique à DATABASE_URL — refus (pas de fallback implicite)"
    );
  }
  const p = parsePostgresUrlSafe(dedicated);
  assertOnlyAllowedQueryParams(p.searchParams);
  if (FORBIDDEN_DATABASES.has(p.database)) {
    throw new Error(`Base PG refusée (DEV/prod interdite): ${p.database}`);
  }
  if (FORBIDDEN_PORTS.has(p.port)) {
    throw new Error(
      `Port PG refusé (instance habituelle interdite): ${p.port}`
    );
  }
  if (!isExactP1cSqConcurrencyTarget(dedicated)) {
    const e = SQ_CONCURRENCY_P1C_EXPECTED;
    throw new Error(
      `Base PG refusée (cible Phase 1C exacte requise ${e.hostname}:${e.port}/${e.database} role=${e.username}). Reçu ${p.hostname}:${p.port}/${p.database} role=${p.username}`
    );
  }
  return dedicated;
}

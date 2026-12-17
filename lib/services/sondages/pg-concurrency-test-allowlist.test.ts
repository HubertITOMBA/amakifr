import { describe, expect, it } from "vitest";
import {
  isAllowedSqConcurrencyDatabase,
  isAllowedSqConcurrencyPgTestUrl,
  isExactP1cSqConcurrencyTarget,
  parsePostgresUrlSafe,
  resolveAuthorizedSqConcurrencyPgTestUrl,
  SQ_CONCURRENCY_P1C_EXPECTED,
} from "@/lib/services/sondages/pg-concurrency-test-allowlist";

const p1cUrl = `postgresql://${SQ_CONCURRENCY_P1C_EXPECTED.username}:secret@${SQ_CONCURRENCY_P1C_EXPECTED.hostname}:${SQ_CONCURRENCY_P1C_EXPECTED.port}/${SQ_CONCURRENCY_P1C_EXPECTED.database}`;

function env( partial: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return { ...partial } as NodeJS.ProcessEnv;
}

describe("pg-concurrency-test-allowlist", () => {
  it("refuse amakifr_db / amakifr / port 5432 / hôte distant", () => {
    expect(isAllowedSqConcurrencyDatabase("amakifr_db")).toBe(false);
    expect(isAllowedSqConcurrencyDatabase("amakifr")).toBe(false);
    expect(
      isAllowedSqConcurrencyPgTestUrl(
        "postgresql://u:p@127.0.0.1:5432/amakifr_sq_concurrency_test_20261213_p1c"
      )
    ).toBe(false);
    expect(
      isAllowedSqConcurrencyPgTestUrl(
        "postgresql://u:p@db.example:55432/amakifr_sq_concurrency_test_20261213_p1c"
      )
    ).toBe(false);
  });

  it("refuse schémas, query params, multi-hôtes et chemins ambigus", () => {
    expect(
      isExactP1cSqConcurrencyTarget(p1cUrl + "?schema=public")
    ).toBe(false);
    expect(
      isExactP1cSqConcurrencyTarget(
        "mysql://p1c_quiz_app:secret@127.0.0.1:55432/amakifr_sq_concurrency_test_20261213_p1c"
      )
    ).toBe(false);
    expect(() =>
      parsePostgresUrlSafe(
        "postgresql://p1c_quiz_app:secret@127.0.0.1:55432/db/extra"
      )
    ).toThrow(/ambigu/i);
    expect(() =>
      parsePostgresUrlSafe(
        "postgresql://p1c_quiz_app:secret@127.0.0.1:55432,127.0.0.1:5432/amakifr_sq_concurrency_test_20261213_p1c"
      )
    ).toThrow(/multi-hôtes/i);
  });

  it("n’accepte la résolution runtime que pour la cible exacte Phase 1C", () => {
    expect(isExactP1cSqConcurrencyTarget(p1cUrl)).toBe(true);
    expect(
      isExactP1cSqConcurrencyTarget(
        "postgresql://p1c_quiz_app:secret@127.0.0.1:55432/amakifr_sq_concurrency_test_20261213"
      )
    ).toBe(false);
    expect(
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: p1cUrl,
          DATABASE_URL: "postgresql://other:x@127.0.0.1:5432/other_db",
        })
      )
    ).toContain(SQ_CONCURRENCY_P1C_EXPECTED.database);

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://p1c_quiz_app:secret@127.0.0.1:55432/amakifr_sq_concurrency_test_20261213",
        })
      )
    ).toThrow(/cible Phase 1C exacte/i);

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://p1c_quiz_app:secret@127.0.0.1:5432/amakifr_sq_concurrency_test_20261213_p1c",
        })
      )
    ).toThrow(/Port PG refusé|cible Phase 1C/i);

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:55432/amakifr_db",
        })
      )
    ).toThrow(/refus|interdite/i);

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: p1cUrl,
          DATABASE_URL: p1cUrl,
        })
      )
    ).toThrow(/identique/i);

    expect(() => resolveAuthorizedSqConcurrencyPgTestUrl(env({}))).toThrow(
      /absent/i
    );

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: p1cUrl,
          PGHOST: "127.0.0.1",
        })
      )
    ).toThrow(/PGHOST/i);

    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: p1cUrl + "?sslmode=disable",
        })
      )
    ).toThrow(/Paramètre URL non autorisé|cible Phase 1C/i);
  });

  it("refuse fragment, 0.0.0.0 et PGHOSTADDR", () => {
    expect(() =>
      parsePostgresUrlSafe(
        "postgresql://p1c_quiz_app:secret@127.0.0.1:55432/amakifr_sq_concurrency_test_20261213_p1c#frag"
      )
    ).toThrow(/Fragment/i);
    expect(() =>
      parsePostgresUrlSafe(
        "postgresql://p1c_quiz_app:secret@0.0.0.0:55432/amakifr_sq_concurrency_test_20261213_p1c"
      )
    ).toThrow(/Hôte/i);
    expect(() =>
      resolveAuthorizedSqConcurrencyPgTestUrl(
        env({
          TEST_DATABASE_URL: p1cUrl,
          PGHOSTADDR: "127.0.0.1",
        })
      )
    ).toThrow(/PGHOSTADDR/i);
  });

  it("parse sans exposer le mot de passe", () => {
    const p = parsePostgresUrlSafe(p1cUrl);
    expect(p).toMatchObject({
      hostname: "127.0.0.1",
      port: 55432,
      database: SQ_CONCURRENCY_P1C_EXPECTED.database,
      username: "p1c_quiz_app",
    });
    expect(JSON.stringify(p)).not.toMatch(/secret/i);
  });
});

/**
 * Requêtes PG ciblées — compteur question / éligibles (base isolée Phase 1C).
 *
 *   AMAKI_RUN_SONDAGES_PG_CONCURRENCY=1
 *   TEST_DATABASE_URL=… (allowlist exacte)
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  SondageKind,
  SondageStatus,
  SondageQuestionLiveEtat,
  UserRole,
  UserStatus,
  type PrismaClient,
} from "@prisma/client";
import {
  resolveAuthorizedSqConcurrencyPgTestUrl,
  parsePostgresUrlSafe,
  SQ_CONCURRENCY_P1C_EXPECTED,
} from "@/lib/services/sondages/pg-concurrency-test-allowlist";
import { queryLiveQuestionEligibleStats } from "@/lib/sondages-admin-live-question-queries";

const EXPLICIT_FLAG = process.env.AMAKI_RUN_SONDAGES_PG_CONCURRENCY === "1";
let authorizedUrl: string | null = null;
let authorizeError: string | null = null;
if (EXPLICIT_FLAG) {
  try {
    authorizedUrl = resolveAuthorizedSqConcurrencyPgTestUrl(process.env);
  } catch (e) {
    authorizeError = e instanceof Error ? e.message : String(e);
  }
}
const runPg = EXPLICIT_FLAG && !!authorizedUrl;
const SUJET_PREFIX = "[P3BIS-STATS]";

let prisma: PrismaClient | null = null;
function pg(): PrismaClient {
  if (!prisma) throw new Error("Prisma non initialisé");
  return prisma;
}

describe("garde PG stats live ADMIN", () => {
  it("sans flag : inactive", () => {
    if (EXPLICIT_FLAG) return;
    expect(runPg).toBe(false);
  });
  it("avec flag : cible 1C", () => {
    if (!EXPLICIT_FLAG) return;
    expect(authorizeError).toBeNull();
    const parsed = parsePostgresUrlSafe(authorizedUrl!);
    expect(parsed.database).toBe(SQ_CONCURRENCY_P1C_EXPECTED.database);
    expect(parsed.port).toBe(SQ_CONCURRENCY_P1C_EXPECTED.port);
  });
});

describe.skipIf(!runPg)("stats live question (PG isolé)", () => {
  beforeAll(async () => {
    const testUrl = authorizedUrl!;
    process.env.DATABASE_URL = testUrl;
    const { PrismaClient: PC } = await import("@prisma/client");
    prisma = new PC({ datasources: { db: { url: testUrl } }, log: ["error"] });
    const id = await prisma.$queryRaw<
      Array<{ db: string; usr: string; port: number | null }>
    >`
      SELECT current_database() AS db, current_user AS usr, inet_server_port() AS port
    `;
    expect(id[0]?.db).toBe(SQ_CONCURRENCY_P1C_EXPECTED.database);
    expect(id[0]?.usr).toBe(SQ_CONCURRENCY_P1C_EXPECTED.username);
    expect(Number(id[0]?.port)).toBe(SQ_CONCURRENCY_P1C_EXPECTED.port);
  });

  afterEach(async () => {
    const db = pg();
    const rows = await db.sondage.findMany({
      where: { sujet: { startsWith: SUJET_PREFIX } },
      select: { id: true },
    });
    for (const row of rows) {
      await db.sondageReponseItem.deleteMany({
        where: { Reponse: { sondageId: row.id } },
      });
      await db.sondageReponse.deleteMany({ where: { sondageId: row.id } });
      await db.sondageOption.deleteMany({
        where: { Question: { sondageId: row.id } },
      });
      await db.sondageQuestion.deleteMany({ where: { sondageId: row.id } });
      await db.sondage.delete({ where: { id: row.id } });
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("compte distinct, ignore inactif et autre quiz", async () => {
    const db = pg();
    const suffix = `${Date.now()}`;
    const quiz = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} ${suffix}`,
        dateDebut: new Date(),
        dateFin: new Date(Date.now() + 86400000),
        status: SondageStatus.Ouvert,
        kind: SondageKind.Quiz,
        modeEnDirect: true,
        createdBy: "user-conc-admin-quiz",
        questions: {
          create: [
            {
              ordre: 0,
              libelle: "Q1",
              type: "ChoixMultiple",
              obligatoire: true,
              liveEtat: SondageQuestionLiveEtat.Ouverte,
              options: {
                create: [
                  { ordre: 0, libelle: "A", estCorrecte: true },
                  { ordre: 1, libelle: "B", estCorrecte: false },
                ],
              },
            },
          ],
        },
      },
      include: { questions: { include: { options: true } } },
    });
    const q = quiz.questions[0];
    const other = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} other ${suffix}`,
        dateDebut: new Date(),
        dateFin: new Date(Date.now() + 86400000),
        status: SondageStatus.Ouvert,
        kind: SondageKind.Quiz,
        modeEnDirect: true,
        createdBy: "user-conc-admin-quiz",
        questions: {
          create: [
            {
              ordre: 0,
              libelle: "QX",
              type: "ChoixUnique",
              obligatoire: true,
              liveEtat: SondageQuestionLiveEtat.Ouverte,
              options: {
                create: [{ ordre: 0, libelle: "Z", estCorrecte: true }],
              },
            },
          ],
        },
      },
      include: { questions: { include: { options: true } } },
    });

    const membre = await db.adherent.findFirst({
      where: { User: { role: UserRole.MEMBRE, status: UserStatus.Actif } },
      select: { id: true },
    });
    expect(membre).toBeTruthy();

    const rep = await db.sondageReponse.create({
      data: {
        sondageId: quiz.id,
        adherentId: membre!.id,
      },
    });
    await db.sondageReponseItem.createMany({
      data: [
        {
          reponseId: rep.id,
          questionId: q.id,
          optionId: q.options[0].id,
        },
        {
          reponseId: rep.id,
          questionId: q.id,
          optionId: q.options[1].id,
        },
      ],
    });
    const otherRep = await db.sondageReponse.create({
      data: {
        sondageId: other.id,
        adherentId: membre!.id,
      },
    });
    await db.sondageReponseItem.create({
      data: {
        reponseId: otherRep.id,
        questionId: other.questions[0].id,
        optionId: other.questions[0].options[0].id,
      },
    });

    const stats = await queryLiveQuestionEligibleStats(db, {
      sondageId: quiz.id,
      questionId: q.id,
    });
    expect(stats.reponses).toBe(1);
    expect(stats.eligibles).toBeGreaterThanOrEqual(1);
    expect(stats.percent === null || stats.percent <= 100).toBe(true);
  });
});

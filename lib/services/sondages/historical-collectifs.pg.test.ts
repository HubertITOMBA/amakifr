/**
 * Résultats collectifs historiques vs participation courante (PG isolé).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  SondageKind,
  SondageStatus,
  UserRole,
  UserStatus,
  type PrismaClient,
} from "@prisma/client";
import type { AuthContext } from "@/lib/auth-context";
import {
  resolveAuthorizedSqConcurrencyPgTestUrl,
  parsePostgresUrlSafe,
  SQ_CONCURRENCY_P1C_EXPECTED,
} from "@/lib/services/sondages/pg-concurrency-test-allowlist";
import { queryLiveQuestionEligibleStats } from "@/lib/sondages-admin-live-question-queries";
import { buildSondageSynthese } from "@/lib/sondages-synthese";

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
const SUJET_PREFIX = "[P3CLOT-HIST]";
const EMAIL = "@p3clot.example.test";

let prisma: PrismaClient | null = null;
let submitMySurveyAnswers: typeof import("@/lib/services/sondages/submit-my-survey-answers").submitMySurveyAnswers;
let closeSondageService: typeof import("@/lib/services/sondages/publish-and-close-sondage").closeSondageService;
let getMySurveyCollectiveResults: typeof import("@/lib/services/sondages/get-my-surveys").getMySurveyCollectiveResults;
let getMySurveyPersonalSynthese: typeof import("@/lib/services/sondages/get-my-surveys").getMySurveyPersonalSynthese;

function pg(): PrismaClient {
  if (!prisma) throw new Error("Prisma non initialisé");
  return prisma;
}

function actor(userId: string, role: string, adherentId: string): AuthContext {
  return {
    userId,
    role,
    status: "Actif",
    email: `${userId}${EMAIL}`,
    name: userId,
    sessionId: null,
    adminRoles: [],
    adherentId,
    channel: "mobile",
  };
}

const users = [
  { id: "user-p3clot-membre", role: UserRole.MEMBRE },
  { id: "user-p3clot-admin", role: UserRole.ADMIN },
  { id: "user-p3clot-presid", role: UserRole.PRESID },
  { id: "user-p3clot-vicepr", role: UserRole.VICEPR },
];

describe("garde PG historiques", () => {
  it("sans flag : inactive", () => {
    if (EXPLICIT_FLAG) return;
    expect(runPg).toBe(false);
  });
  it("avec flag : cible 1C", () => {
    if (!EXPLICIT_FLAG) return;
    expect(authorizeError).toBeNull();
    expect(parsePostgresUrlSafe(authorizedUrl!).port).toBe(
      SQ_CONCURRENCY_P1C_EXPECTED.port
    );
  });
});

describe.skipIf(!runPg)("collectifs historiques (PG)", () => {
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
    submitMySurveyAnswers = (
      await import("@/lib/services/sondages/submit-my-survey-answers")
    ).submitMySurveyAnswers;
    closeSondageService = (
      await import("@/lib/services/sondages/publish-and-close-sondage")
    ).closeSondageService;
    const surveys = await import("@/lib/services/sondages/get-my-surveys");
    getMySurveyCollectiveResults = surveys.getMySurveyCollectiveResults;
    getMySurveyPersonalSynthese = surveys.getMySurveyPersonalSynthese;
    for (const u of users) {
      await pg().user.upsert({
        where: { email: `${u.id}${EMAIL}` },
        update: { status: UserStatus.Actif, role: u.role },
        create: {
          id: u.id,
          name: u.id,
          email: `${u.id}${EMAIL}`,
          password: "x",
          role: u.role,
          status: UserStatus.Actif,
          emailVerified: new Date(),
        },
      });
      await pg().adherent.upsert({
        where: { id: `adh-${u.id}` },
        update: {},
        create: {
          id: `adh-${u.id}`,
          userId: u.id,
          firstname: u.role,
          lastname: "Clot",
          civility: "Monsieur",
        },
      });
    }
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

  async function seedClosedQuiz(kind: "live" | "classique" | "sondage") {
    const db = pg();
    const quiz = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} ${kind}`,
        dateDebut: new Date(Date.now() - 3600_000),
        dateFin: new Date(Date.now() + 86400_000),
        status: SondageStatus.Ouvert,
        kind: kind === "sondage" ? SondageKind.Sondage : SondageKind.Quiz,
        modeEnDirect: kind === "live",
        resultatsVisiblesAdherents: false,
        createdBy: users[1].id,
        questions: {
          create: [
            {
              ordre: 0,
              libelle: "Q1",
              type: "ChoixUnique",
              obligatoire: true,
              options: {
                create: [{ ordre: 0, libelle: "A", estCorrecte: true }],
              },
            },
          ],
        },
      },
      include: { questions: { include: { options: true } } },
    });
    const q = quiz.questions[0];
    if (kind === "live") {
      await db.sondageQuestion.update({
        where: { id: q.id },
        data: { liveEtat: "Ouverte" },
      });
    }
    for (const u of users) {
      await submitMySurveyAnswers(
        actor(u.id, u.role, `adh-${u.id}`),
        quiz.id,
        {
          items: [{ questionId: q.id, optionId: q.options[0].id }],
          mode: "partial",
        }
      );
    }
    await closeSondageService(quiz.id);
    await db.sondage.update({
      where: { id: quiz.id },
      data: { resultatsVisiblesAdherents: true },
    });
    return { quiz, q };
  }

  async function assertHistoricalCollectifs(kind: "live" | "classique" | "sondage") {
    const db = pg();
    const { quiz, q } = await seedClosedQuiz(kind);
    const loaded = await db.sondage.findUniqueOrThrow({
      where: { id: quiz.id },
      include: {
        questions: { include: { options: true, lignesMatrice: true } },
        reponses: { include: { items: true } },
      },
    });
    const before = buildSondageSynthese({
      sondageId: loaded.id,
      sujet: loaded.sujet,
      dateDebut: loaded.dateDebut,
      dateFin: loaded.dateFin,
      status: loaded.status,
      totalAdherentsActifs: 0,
      effectifHistoriqueDisponible: false,
      questions: loaded.questions,
      reponses: loaded.reponses,
    });
    expect(before.totalReponses).toBe(4);
    expect(before.questions[0].choix?.[0].count).toBe(4);

    const persoBefore = await getMySurveyPersonalSynthese(
      actor(users[0].id, "MEMBRE", `adh-${users[0].id}`),
      quiz.id
    );

    await db.user.update({
      where: { id: users[0].id },
      data: { status: UserStatus.Inactif },
    });
    await db.user.upsert({
      where: { email: `user-p3clot-new${EMAIL}` },
      update: { status: UserStatus.Actif },
      create: {
        id: "user-p3clot-new",
        name: "new",
        email: `user-p3clot-new${EMAIL}`,
        password: "x",
        role: UserRole.MEMBRE,
        status: UserStatus.Actif,
        emailVerified: new Date(),
      },
    });
    await db.adherent.upsert({
      where: { id: "adh-user-p3clot-new" },
      update: {},
      create: {
        id: "adh-user-p3clot-new",
        userId: "user-p3clot-new",
        firstname: "New",
        lastname: "Clot",
        civility: "Monsieur",
      },
    });

    const afterDb = await db.sondage.findUniqueOrThrow({
      where: { id: quiz.id },
      include: {
        questions: { include: { options: true, lignesMatrice: true } },
        reponses: { include: { items: true } },
      },
    });
    const after = buildSondageSynthese({
      sondageId: afterDb.id,
      sujet: afterDb.sujet,
      dateDebut: afterDb.dateDebut,
      dateFin: afterDb.dateFin,
      status: afterDb.status,
      totalAdherentsActifs: 0,
      effectifHistoriqueDisponible: false,
      questions: afterDb.questions,
      reponses: afterDb.reponses,
    });
    expect(after.totalReponses).toBe(before.totalReponses);
    expect(after.questions[0].choix?.[0].count).toBe(
      before.questions[0].choix?.[0].count
    );
    expect(after.tauxParticipation).toBeNull();

    const api = await getMySurveyCollectiveResults(
      actor(users[1].id, "ADMIN", `adh-${users[1].id}`),
      quiz.id
    );
    expect(api.totalReponses).toBe(4);
    expect(api.questions[0].choix?.[0].count).toBe(4);
    expect(api.effectifHistoriqueDisponible).toBe(false);

    const persoAfter = await getMySurveyPersonalSynthese(
      actor(users[1].id, "ADMIN", `adh-${users[1].id}`),
      quiz.id
    );
    expect(persoBefore.questions[0].reponses).toEqual(
      expect.any(Array)
    );
    expect(persoAfter.aRepondu).toBe(true);

    const kept = await db.sondageReponse.count({
      where: { sondageId: quiz.id, adherentId: `adh-${users[0].id}` },
    });
    expect(kept).toBe(1);

    const current = await queryLiveQuestionEligibleStats(db, {
      sondageId: quiz.id,
      questionId: q.id,
    });
    expect(current.reponses).toBeLessThan(4);

    await db.user.update({
      where: { id: users[0].id },
      data: { status: UserStatus.Actif },
    });
  }

  it("Quiz classique : inactif et nouvel adhérent ne changent pas les collectifs", async () => {
    await assertHistoricalCollectifs("classique");
  });

  it("Quiz en direct : inactif et nouvel adhérent ne changent pas les collectifs", async () => {
    await assertHistoricalCollectifs("live");
  });

  it("Sondage classique : inactif et nouvel adhérent ne changent pas les collectifs", async () => {
    await assertHistoricalCollectifs("sondage");
  });
});

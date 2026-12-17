/**
 * Profils synthétiques — participation Quiz (base isolée Phase 1C).
 *
 *   AMAKI_RUN_SONDAGES_PG_CONCURRENCY=1
 *   TEST_DATABASE_URL=… (allowlist exacte)
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  SondageKind,
  SondageQuestionLiveEtat,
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
import { ServiceError } from "@/lib/service-error";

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
const SUJET_PREFIX = "[P3TER-ELIG]";
const EMAIL_SUFFIX = "@p3ter.example.test";

let prisma: PrismaClient | null = null;
let submitMySurveyAnswers: typeof import("@/lib/services/sondages/submit-my-survey-answers").submitMySurveyAnswers;
let openLiveQuestion: typeof import("@/lib/services/sondages/live-pilot").openLiveQuestion;

function pg(): PrismaClient {
  if (!prisma) throw new Error("Prisma non initialisé");
  return prisma;
}

function actorFor(userId: string, role: string, adherentId: string | null): AuthContext {
  return {
    userId,
    role,
    status: "Actif",
    email: `${userId}${EMAIL_SUFFIX}`,
    name: userId,
    sessionId: null,
    adminRoles: [],
    adherentId,
    channel: "mobile",
  };
}

const profiles = {
  membre: { id: "user-p3ter-membre", role: UserRole.MEMBRE, fiche: true },
  adminFiche: { id: "user-p3ter-admin-fiche", role: UserRole.ADMIN, fiche: true },
  presid: { id: "user-p3ter-presid", role: UserRole.PRESID, fiche: true },
  vicepr: { id: "user-p3ter-vicepr", role: UserRole.VICEPR, fiche: true },
  adminNoFiche: { id: "user-p3ter-admin-nofiche", role: UserRole.ADMIN, fiche: false },
  membreInactif: {
    id: "user-p3ter-membre-inactif",
    role: UserRole.MEMBRE,
    fiche: true,
    inactif: true,
  },
  hist: { id: "user-p3ter-hist", role: UserRole.MEMBRE, fiche: true },
};

async function upsertProfile(
  p: { id: string; role: UserRole; fiche: boolean; inactif?: boolean }
) {
  const db = pg();
  await db.user.upsert({
    where: { email: `${p.id}${EMAIL_SUFFIX}` },
    update: {
      status: p.inactif ? UserStatus.Inactif : UserStatus.Actif,
      role: p.role,
    },
    create: {
      id: p.id,
      name: p.id,
      email: `${p.id}${EMAIL_SUFFIX}`,
      password: "x",
      role: p.role,
      status: p.inactif ? UserStatus.Inactif : UserStatus.Actif,
      emailVerified: new Date(),
    },
  });
  if (p.fiche) {
    const adhId = `adh-${p.id}`;
    await db.adherent.upsert({
      where: { id: adhId },
      update: { userId: p.id },
      create: {
        id: adhId,
        userId: p.id,
        firstname: p.role,
        lastname: "P3ter",
        civility: "Monsieur",
      },
    });
  }
}

async function cleanupSujets() {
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
}

describe("garde PG éligibilité 3A-ter", () => {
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
    expect(parsed.username).toBe(SQ_CONCURRENCY_P1C_EXPECTED.username);
  });
});

describe.skipIf(!runPg)("profils participation (PG isolé)", () => {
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
    submitMySurveyAnswers = (
      await import("@/lib/services/sondages/submit-my-survey-answers")
    ).submitMySurveyAnswers;
    openLiveQuestion = (
      await import("@/lib/services/sondages/live-pilot")
    ).openLiveQuestion;
    for (const p of Object.values(profiles)) {
      await upsertProfile(p);
    }
  });

  afterEach(async () => {
    await cleanupSujets();
  });

  afterAll(async () => {
    await cleanupSujets();
    await prisma?.$disconnect();
  });

  it("quatre rôles avec fiche participent ; sans fiche et inactif refusés", async () => {
    const db = pg();
    const quiz = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} roles`,
        dateDebut: new Date(Date.now() - 3600_000),
        dateFin: new Date(Date.now() + 86400_000),
        status: SondageStatus.Ouvert,
        kind: SondageKind.Quiz,
        modeEnDirect: false,
        createdBy: profiles.adminFiche.id,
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
    const item = { questionId: q.id, optionId: q.options[0].id };

    for (const key of ["membre", "adminFiche", "presid", "vicepr"] as const) {
      const p = profiles[key];
      await submitMySurveyAnswers(
        actorFor(p.id, p.role, `adh-${p.id}`),
        quiz.id,
        { items: [item], mode: "partial" }
      );
    }

    await expect(
      submitMySurveyAnswers(
        actorFor(profiles.adminNoFiche.id, "ADMIN", null),
        quiz.id,
        { items: [item], mode: "partial" }
      )
    ).rejects.toBeInstanceOf(ServiceError);

    await expect(
      submitMySurveyAnswers(
        actorFor(profiles.membreInactif.id, "MEMBRE", `adh-${profiles.membreInactif.id}`),
        quiz.id,
        { items: [item], mode: "partial" }
      )
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const count = await db.sondageReponse.count({ where: { sondageId: quiz.id } });
    expect(count).toBe(4);
  });

  it("historique : réponse conservée, inactif hors compteur courant, modification n’ajoute pas", async () => {
    const db = pg();
    await db.user.update({
      where: { id: profiles.hist.id },
      data: { status: UserStatus.Actif },
    });
    const quiz = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} hist`,
        dateDebut: new Date(Date.now() - 3600_000),
        dateFin: new Date(Date.now() + 86400_000),
        status: SondageStatus.Ouvert,
        kind: SondageKind.Quiz,
        modeEnDirect: true,
        createdBy: profiles.adminFiche.id,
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
    const act = actorFor(profiles.hist.id, "MEMBRE", `adh-${profiles.hist.id}`);
    await submitMySurveyAnswers(act, quiz.id, {
      items: [
        { questionId: q.id, optionId: q.options[0].id },
        { questionId: q.id, optionId: q.options[1].id },
      ],
      mode: "partial",
    });
    const afterMulti = await queryLiveQuestionEligibleStats(db, {
      sondageId: quiz.id,
      questionId: q.id,
    });
    expect(afterMulti.reponses).toBeGreaterThanOrEqual(1);
    const n1 = afterMulti.reponses;
    await submitMySurveyAnswers(act, quiz.id, {
      items: [{ questionId: q.id, optionId: q.options[0].id }],
      mode: "partial",
    });
    const afterEdit = await queryLiveQuestionEligibleStats(db, {
      sondageId: quiz.id,
      questionId: q.id,
    });
    expect(afterEdit.reponses).toBe(n1);

    const beforeInactive = afterEdit.eligibles;
    await db.user.update({
      where: { id: profiles.hist.id },
      data: { status: UserStatus.Inactif },
    });
    const afterInactive = await queryLiveQuestionEligibleStats(db, {
      sondageId: quiz.id,
      questionId: q.id,
    });
    expect(afterInactive.eligibles).toBe(beforeInactive - 1);
    expect(afterInactive.reponses).toBe(n1 - 1);
    const kept = await db.sondageReponse.count({
      where: { sondageId: quiz.id, adherentId: `adh-${profiles.hist.id}` },
    });
    expect(kept).toBe(1);
    await expect(
      submitMySurveyAnswers(act, quiz.id, {
        items: [{ questionId: q.id, optionId: q.options[0].id }],
        mode: "partial",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(afterInactive.eligibles).toBeGreaterThanOrEqual(0);
    if (afterInactive.eligibles === 0) {
      expect(afterInactive.percent).toBeNull();
    } else {
      expect(afterInactive.percent).toBeLessThanOrEqual(100);
    }
  });

  it("ADMIN inactif : pilotage refusé, aucune mutation", async () => {
    const db = pg();
    await db.user.update({
      where: { id: profiles.adminNoFiche.id },
      data: { status: UserStatus.Inactif, role: UserRole.ADMIN },
    });
    const quiz = await db.sondage.create({
      data: {
        sujet: `${SUJET_PREFIX} pilot`,
        dateDebut: new Date(Date.now() - 3600_000),
        dateFin: new Date(Date.now() + 86400_000),
        status: SondageStatus.Ouvert,
        kind: SondageKind.Quiz,
        modeEnDirect: true,
        createdBy: profiles.adminFiche.id,
        questions: {
          create: [
            {
              ordre: 0,
              libelle: "Q1",
              type: "ChoixUnique",
              obligatoire: true,
              liveEtat: SondageQuestionLiveEtat.EnAttente,
              options: {
                create: [{ ordre: 0, libelle: "A", estCorrecte: true }],
              },
            },
          ],
        },
      },
      include: { questions: true },
    });
    const q = quiz.questions[0];
    await expect(
      openLiveQuestion(
        actorFor(profiles.adminNoFiche.id, "ADMIN", null),
        quiz.id,
        q.id
      )
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const row = await db.sondageQuestion.findUnique({ where: { id: q.id } });
    expect(row?.liveEtat).toBe(SondageQuestionLiveEtat.EnAttente);

    await db.user.update({
      where: { id: profiles.adminNoFiche.id },
      data: { status: UserStatus.Actif },
    });
    const ok = await openLiveQuestion(
      actorFor(profiles.adminNoFiche.id, "ADMIN", null),
      quiz.id,
      q.id
    );
    expect(ok.applied).toBe(true);
  });
});

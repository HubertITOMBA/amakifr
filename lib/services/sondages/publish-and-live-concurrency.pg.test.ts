/**
 * Concurrence PG — publish atomique, open×open, close×submit, obsolescence, etc.
 *
 * Lancement EXPLICITE uniquement :
 *   AMAKI_RUN_SONDAGES_PG_CONCURRENCY=1
 *   TEST_DATABASE_URL=…/amakifr_sq_concurrency_test_YYYYMMDD (base jetable allowlistée)
 *
 * Refus absolu de amakifr_db / amakifr.
 * Pas de fallback silencieux sur DATABASE_URL.
 * Un `vitest run` standard (sans flag) ne charge pas Prisma ni les services DB.
 */
import { beforeAll, afterAll, afterEach, describe, expect, it } from "vitest";
import {
  SondageKind,
  SondageStatus,
  SondageQuestionLiveEtat,
  UserRole,
  UserStatus,
  type PrismaClient,
} from "@prisma/client";
import type { AuthContext } from "@/lib/auth-context";
import type { PublishSondageDeps } from "@/lib/services/sondages/publish-and-close-sondage";
import {
  resolveAuthorizedSqConcurrencyPgTestUrl,
  parsePostgresUrlSafe,
  SQ_CONCURRENCY_P1C_EXPECTED,
} from "@/lib/services/sondages/pg-concurrency-test-allowlist";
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
const SUJET_PREFIX = "[CONC-PG]";
const CONC_TIMEOUT_MS = 45_000;

let prisma: PrismaClient | null = null;
let prismaB: PrismaClient | null = null;
let publishSondageService: typeof import("@/lib/services/sondages/publish-and-close-sondage").publishSondageService;
let closeSondageService: typeof import("@/lib/services/sondages/publish-and-close-sondage").closeSondageService;
let openLiveQuestion: typeof import("@/lib/services/sondages/live-pilot").openLiveQuestion;
let closeLiveQuestion: typeof import("@/lib/services/sondages/live-pilot").closeLiveQuestion;
let revealLiveQuestionCorrige: typeof import("@/lib/services/sondages/live-pilot").revealLiveQuestionCorrige;
let openNextLiveQuestion: typeof import("@/lib/services/sondages/live-pilot").openNextLiveQuestion;
let closeLiveQuiz: typeof import("@/lib/services/sondages/live-pilot").closeLiveQuiz;
let submitMySurveyAnswers: typeof import("@/lib/services/sondages/submit-my-survey-answers").submitMySurveyAnswers;

function pg(): PrismaClient {
  if (!prisma) throw new Error("Client Prisma PG non initialisé (suite inactive)");
  return prisma;
}

function actor(
  role: "ADMIN" | "ADMIN2" | "PRESID" | "VICEPR" | "MEMBRE"
): AuthContext {
  const map = {
    ADMIN: {
      userId: "user-conc-admin-quiz",
      email: "admin.conc.quiz@example.test",
      name: "Admin Conc",
      role: "ADMIN" as const,
      channel: "web" as const,
      adherentId: null as string | null,
    },
    ADMIN2: {
      userId: "user-conc-admin2-quiz",
      email: "admin2.conc.quiz@example.test",
      name: "Admin2 Conc",
      role: "ADMIN" as const,
      channel: "web" as const,
      adherentId: null as string | null,
    },
    PRESID: {
      userId: "user-conc-presid-quiz",
      email: "presid.conc.quiz@example.test",
      name: "Presid Conc",
      role: "PRESID" as const,
      channel: "mobile" as const,
      adherentId: null as string | null,
    },
    VICEPR: {
      userId: "user-conc-vicepr-quiz",
      email: "vicepr.conc.quiz@example.test",
      name: "Vicepr Conc",
      role: "VICEPR" as const,
      channel: "mobile" as const,
      adherentId: null as string | null,
    },
    MEMBRE: {
      userId: "user-conc-membre-quiz",
      email: "membre.conc.quiz@example.test",
      name: "Membre Conc",
      role: "MEMBRE" as const,
      channel: "mobile" as const,
      adherentId: "adh-conc-membre" as string | null,
    },
  } as const;
  const m = map[role];
  return {
    userId: m.userId,
    role: m.role,
    status: "Actif",
    email: m.email,
    name: m.name,
    sessionId: null,
    adminRoles: [],
    adherentId: m.adherentId,
    channel: m.channel,
  };
}

function gate(): { wait: Promise<void>; release: () => void } {
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  return { wait, release };
}

async function withBound<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<T>((_, rej) => {
        timer = setTimeout(
          () => rej(new Error(`TIMEOUT ${ms}ms: ${label}`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ensureSeeds() {
  const db = pg();
  const users: Array<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
  }> = [
    {
      id: "user-conc-admin-quiz",
      email: "admin.conc.quiz@example.test",
      name: "Admin Conc Quiz",
      role: UserRole.ADMIN,
    },
    {
      id: "user-conc-admin2-quiz",
      email: "admin2.conc.quiz@example.test",
      name: "Admin2 Conc Quiz",
      role: UserRole.ADMIN,
    },
    {
      id: "user-conc-presid-quiz",
      email: "presid.conc.quiz@example.test",
      name: "Presid Conc Quiz",
      role: UserRole.PRESID,
    },
    {
      id: "user-conc-vicepr-quiz",
      email: "vicepr.conc.quiz@example.test",
      name: "Vicepr Conc Quiz",
      role: UserRole.VICEPR,
    },
    {
      id: "user-conc-membre-quiz",
      email: "membre.conc.quiz@example.test",
      name: "Membre Conc Quiz",
      role: UserRole.MEMBRE,
    },
  ];
  for (const u of users) {
    await db.user.upsert({
      where: { email: u.email },
      update: { status: UserStatus.Actif, role: u.role },
      create: {
        id: u.id,
        name: u.name,
        email: u.email,
        password: "x",
        role: u.role,
        status: UserStatus.Actif,
        emailVerified: new Date(),
      },
    });
  }
  await db.adherent.upsert({
    where: { id: "adh-conc-membre" },
    update: {},
    create: {
      id: "adh-conc-membre",
      userId: "user-conc-membre-quiz",
      firstname: "Membre",
      lastname: "Conc",
      civility: "Monsieur",
    },
  });
}

async function cleanupConcQuizzes() {
  const db = pg();
  const rows = await db.sondage.findMany({
    where: { sujet: { startsWith: SUJET_PREFIX } },
    select: { id: true },
  });
  for (const row of rows) {
    const reponses = await db.sondageReponse.findMany({
      where: { sondageId: row.id },
      select: { id: true },
    });
    const reponseIds = reponses.map((r) => r.id);
    if (reponseIds.length) {
      await db.sondageReponseItem.deleteMany({
        where: { reponseId: { in: reponseIds } },
      });
    }
    await db.sondageReponse.deleteMany({ where: { sondageId: row.id } });
    await db.sondageOption.deleteMany({
      where: { Question: { sondageId: row.id } },
    });
    await db.sondageQuestion.deleteMany({ where: { sondageId: row.id } });
    await db.sondage.delete({ where: { id: row.id } });
  }
}

async function createLiveQuiz(opts: {
  sujetSuffix: string;
  questionCount: number;
  firstOpen?: boolean;
  secondOpen?: boolean;
}) {
  const db = pg();
  const questions = Array.from({ length: opts.questionCount }, (_, i) => ({
    ordre: i,
    libelle: `Q${i + 1}`,
    type: "ChoixUnique" as const,
    obligatoire: true,
    liveEtat:
      (opts.firstOpen && i === 0) || (opts.secondOpen && i === 1)
        ? SondageQuestionLiveEtat.Ouverte
        : i === 0 && opts.secondOpen
          ? SondageQuestionLiveEtat.Fermee
          : SondageQuestionLiveEtat.EnAttente,
    options: {
      create: [
        { ordre: 0, libelle: "Oui", estCorrecte: true },
        { ordre: 1, libelle: "Non", estCorrecte: false },
      ],
    },
  }));

  return db.sondage.create({
    data: {
      sujet: `${SUJET_PREFIX} ${opts.sujetSuffix} ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      introduction: null,
      dateDebut: new Date(Date.now() - 3600000),
      dateFin: new Date(Date.now() + 86400000 * 7),
      status: SondageStatus.Ouvert,
      kind: SondageKind.Quiz,
      modeEnDirect: true,
      createdBy: "user-conc-admin-quiz",
      questions: { create: questions },
    },
    include: {
      questions: { include: { options: true }, orderBy: { ordre: "asc" } },
    },
  });
}

describe("garde lancement explicite PG concurrence sondages", () => {
  it("sans flag : suite inactive (pas de client Prisma)", () => {
    if (EXPLICIT_FLAG) return;
    expect(runPg).toBe(false);
    expect(prisma).toBeNull();
  });

  it("avec flag : autorisation exacte Phase 1C obligatoire (sinon échec, pas skip silencieux)", () => {
    if (!EXPLICIT_FLAG) return;
    expect(authorizeError).toBeNull();
    expect(authorizedUrl).toBeTruthy();
    const parsed = parsePostgresUrlSafe(authorizedUrl!);
    expect(parsed).toMatchObject({
      hostname: SQ_CONCURRENCY_P1C_EXPECTED.hostname,
      port: SQ_CONCURRENCY_P1C_EXPECTED.port,
      database: SQ_CONCURRENCY_P1C_EXPECTED.database,
      username: SQ_CONCURRENCY_P1C_EXPECTED.username,
    });
    expect(["amakifr_db", "amakifr"]).not.toContain(parsed.database);
    expect(parsed.port).not.toBe(5432);
  });
});

describe.skipIf(!runPg)("concurrence PG publish + live (base jetable)", () => {
  beforeAll(async () => {
    const testUrl = authorizedUrl!;
    // Isoler le singleton app AVANT import des services
    const g = globalThis as { prisma?: PrismaClient };
    if (g.prisma) {
      try {
        await g.prisma.$disconnect();
      } catch {
        /* ignore */
      }
      g.prisma = undefined;
    }
    process.env.DATABASE_URL = testUrl;

    const { PrismaClient: PC } = await import("@prisma/client");
    prisma = new PC({
      datasources: { db: { url: testUrl } },
      log: ["error"],
    });
    prismaB = new PC({
      datasources: { db: { url: testUrl } },
      log: ["error"],
    });

    const id = await prisma.$queryRaw<
      Array<{ db: string; usr: string; port: number | null }>
    >`
      SELECT current_database() AS db,
             current_user AS usr,
             inet_server_port() AS port
    `;
    expect(id[0]?.db).toBe(SQ_CONCURRENCY_P1C_EXPECTED.database);
    expect(id[0]?.usr).toBe(SQ_CONCURRENCY_P1C_EXPECTED.username);
    expect(Number(id[0]?.port)).toBe(SQ_CONCURRENCY_P1C_EXPECTED.port);
    expect(id[0]?.db).not.toBe("amakifr_db");
    expect(id[0]?.db).not.toBe("amakifr");

    const idB = await prismaB.$queryRaw<
      Array<{ db: string; usr: string; port: number | null }>
    >`
      SELECT current_database() AS db,
             current_user AS usr,
             inet_server_port() AS port
    `;
    expect(idB[0]?.db).toBe(id[0]?.db);
    expect(idB[0]?.usr).toBe(id[0]?.usr);
    expect(Number(idB[0]?.port)).toBe(Number(id[0]?.port));

    const pub = await import("@/lib/services/sondages/publish-and-close-sondage");
    publishSondageService = pub.publishSondageService;
    closeSondageService = pub.closeSondageService;

    const live = await import("@/lib/services/sondages/live-pilot");
    openLiveQuestion = live.openLiveQuestion;
    closeLiveQuestion = live.closeLiveQuestion;
    revealLiveQuestionCorrige = live.revealLiveQuestionCorrige;
    openNextLiveQuestion = live.openNextLiveQuestion;
    closeLiveQuiz = live.closeLiveQuiz;

    const submit = await import("@/lib/services/sondages/submit-my-survey-answers");
    submitMySurveyAnswers = submit.submitMySurveyAnswers;

    // Vérifier que le singleton app pointe aussi vers la base jetable
    const { db } = await import("@/lib/db");
    const appDb = await db.$queryRaw<Array<{ db: string }>>`
      SELECT current_database() AS db
    `;
    expect(appDb[0]?.db).toBe(id[0]?.db);

    await ensureSeeds();
    await cleanupConcQuizzes();
  }, 90_000);

  afterEach(async () => {
    await cleanupConcQuizzes();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanupConcQuizzes();
      await prisma.$disconnect();
      prisma = null;
    }
    if (prismaB) {
      await prismaB.$disconnect();
      prismaB = null;
    }
  });

  it(
    "deux publishSondage concurrents → 1 transition, 1 appel/canal (email, in-app, push)",
    async () => {
      const draft = await pg().sondage.create({
        data: {
          sujet: `${SUJET_PREFIX} publish ${Date.now()}`,
          introduction: null,
          dateDebut: new Date(),
          dateFin: new Date(Date.now() + 86400000 * 7),
          status: SondageStatus.Brouillon,
          kind: SondageKind.Quiz,
          createdBy: "user-conc-admin-quiz",
          questions: {
            create: [
              {
                ordre: 0,
                libelle: "Q",
                type: "ChoixUnique",
                obligatoire: true,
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
      });

      const channels = { email: 0, inApp: 0, push: 0 };
      const deps: PublishSondageDeps = {
        sendInvitations: async () => {
          channels.email += 1;
          return { sentCount: 1, failedCount: 0, skippedCount: 0, errors: [] };
        },
        notifyInApp: async () => {
          channels.inApp += 1;
          channels.push += 1;
          return {
            createdCount: 1,
            skippedDuplicateCount: 0,
            skippedIneligibleCount: 0,
            recipientUserIds: ["user-conc-membre-quiz"],
          };
        },
      };

      const [a, b] = await withBound(
        Promise.all([
          publishSondageService(draft.id, deps),
          publishSondageService(draft.id, deps),
        ]),
        CONC_TIMEOUT_MS,
        "publish×publish"
      );

      const winners = [a, b].filter((r) => r.success).length;
      const losers = [a, b].filter((r) => !r.success).length;
      const final = await pg().sondage.findUnique({ where: { id: draft.id } });

      expect(winners).toBe(1);
      expect(losers).toBe(1);
      expect(final?.status).toBe(SondageStatus.Ouvert);
      expect(channels).toEqual({ email: 1, inApp: 1, push: 1 });
    },
    CONC_TIMEOUT_MS
  );

  it(
    "barrière open×open : deux ADMIN ouvrent Q1 et Q2 → au plus une ouverte",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "open-x-open",
        questionCount: 2,
        firstOpen: false,
      });
      const q1 = quiz.questions[0]!;
      const q2 = quiz.questions[1]!;

      const g = gate();
      const open1P = openLiveQuestion(actor("ADMIN"), quiz.id, q1.id, {
        afterQuestionsLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));

      const open2P = openLiveQuestion(actor("ADMIN2"), quiz.id, q2.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const open1 = await withBound(open1P, CONC_TIMEOUT_MS, "open1");
      const open2 = await withBound(open2P, CONC_TIMEOUT_MS, "open2");
      expect(open1.applied).toBe(true);
      expect(open2.applied).toBe(false);
      expect(open2.message).toMatch(/ouverte|fermez/i);

      const etats = await pg().sondageQuestion.findMany({
        where: { sondageId: quiz.id },
        orderBy: { ordre: "asc" },
        select: { id: true, liveEtat: true },
      });
      const ouvertes = etats.filter(
        (q) => q.liveEtat === SondageQuestionLiveEtat.Ouverte
      );
      expect(ouvertes).toHaveLength(1);
      expect(ouvertes[0]!.id).toBe(q1.id);
      expect(etats.find((q) => q.id === q2.id)?.liveEtat).toBe(
        SondageQuestionLiveEtat.EnAttente
      );
    },
    CONC_TIMEOUT_MS
  );

  it(
    "barrière closeSondage×submit : soumission d’abord → réponse conservée",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "quiz-close-submit-first",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const opt = q.options.find((o) => o.estCorrecte)!;
      const g = gate();

      const submitP = submitMySurveyAnswers(
        actor("MEMBRE"),
        quiz.id,
        { items: [{ questionId: q.id, optionId: opt.id }], mode: "partial" },
        { afterLiveEtatLocked: () => g.wait }
      );
      await new Promise((r) => setTimeout(r, 150));

      const closeP = closeSondageService(quiz.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      await expect(
        withBound(submitP, CONC_TIMEOUT_MS, "submit-first")
      ).resolves.toMatchObject({ id: expect.any(String) });
      await expect(
        withBound(closeP, CONC_TIMEOUT_MS, "close-after")
      ).resolves.toMatchObject({ success: true });

      const items = await pg().sondageReponseItem.count({
        where: { questionId: q.id },
      });
      const status = await pg().sondage.findUnique({
        where: { id: quiz.id },
        select: { status: true },
      });
      expect(items).toBe(1);
      expect(status?.status).toBe(SondageStatus.Cloture);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "barrière closeSondage×submit : clôture d’abord → soumission refusée, 0 écriture",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "quiz-close-close-first",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const opt = q.options.find((o) => o.estCorrecte)!;
      const g = gate();

      const closeP = closeSondageService(quiz.id, {
        afterSondageLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));

      const submitP = submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q.id, optionId: opt.id }],
        mode: "partial",
      }).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      await expect(
        withBound(closeP, CONC_TIMEOUT_MS, "close-first")
      ).resolves.toMatchObject({ success: true });
      const submitRes = await withBound(submitP, CONC_TIMEOUT_MS, "submit-lose");
      expect(submitRes.ok).toBe(false);
      if (!submitRes.ok) {
        expect(submitRes.error).toMatchObject({
          code: "FORBIDDEN",
          message: expect.stringMatching(/clôturé/i),
        });
      }

      const items = await pg().sondageReponseItem.count({
        where: { questionId: q.id },
      });
      expect(items).toBe(0);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "barrière closeLiveQuestion×submit : soumission d’abord → réponse conservée",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "live-close-submit-first",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const opt = q.options.find((o) => o.estCorrecte)!;
      const g = gate();

      const submitP = submitMySurveyAnswers(
        actor("MEMBRE"),
        quiz.id,
        { items: [{ questionId: q.id, optionId: opt.id }], mode: "partial" },
        { afterLiveEtatLocked: () => g.wait }
      );
      await new Promise((r) => setTimeout(r, 150));

      const closeP = closeLiveQuestion(actor("ADMIN"), quiz.id, q.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      await expect(
        withBound(submitP, CONC_TIMEOUT_MS, "submit-vs-closeQ")
      ).resolves.toMatchObject({ id: expect.any(String) });
      const closeRes = await withBound(closeP, CONC_TIMEOUT_MS, "closeQ-after");
      expect(closeRes.applied).toBe(true);

      const items = await pg().sondageReponseItem.count({
        where: { questionId: q.id },
      });
      const etat = await pg().sondageQuestion.findUnique({ where: { id: q.id } });
      expect(items).toBe(1);
      expect(etat?.liveEtat).toBe(SondageQuestionLiveEtat.Fermee);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "barrière closeLiveQuestion×submit : fermeture d’abord → soumission refusée, 0 écriture",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "live-close-close-first",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const opt = q.options.find((o) => o.estCorrecte)!;
      const g = gate();

      const closeP = closeLiveQuestion(actor("ADMIN"), quiz.id, q.id, {
        afterQuestionLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));

      const submitP = submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q.id, optionId: opt.id }],
        mode: "partial",
      }).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const closeRes = await withBound(closeP, CONC_TIMEOUT_MS, "closeQ-first");
      expect(closeRes.applied).toBe(true);
      const submitRes = await withBound(submitP, CONC_TIMEOUT_MS, "submit-after-closeQ");
      expect(submitRes.ok).toBe(false);
      if (!submitRes.ok) {
        expect(submitRes.error).toMatchObject({
          code: "FORBIDDEN",
          message: expect.stringMatching(/n’accepte plus/i),
        });
      }

      const items = await pg().sondageReponseItem.count({
        where: { questionId: q.id },
      });
      expect(items).toBe(0);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "deux closeLiveQuestion concurrents → une seule transition Fermee",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "close-x-close",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const g = gate();

      const c1 = closeLiveQuestion(actor("ADMIN"), quiz.id, q.id, {
        afterQuestionLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));
      const c2 = closeLiveQuestion(actor("ADMIN2"), quiz.id, q.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const r1 = await withBound(c1, CONC_TIMEOUT_MS, "close1");
      const r2 = await withBound(c2, CONC_TIMEOUT_MS, "close2");
      const applied = [r1, r2].filter((r) => r.applied).length;
      expect(applied).toBe(1);
      expect([r1, r2].some((r) => !r.applied)).toBe(true);

      const etat = await pg().sondageQuestion.findUnique({ where: { id: q.id } });
      expect(etat?.liveEtat).toBe(SondageQuestionLiveEtat.Fermee);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "deux openNext concurrents → une seule ouverture de Q2",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "next-x-next",
        questionCount: 2,
        firstOpen: false,
      });
      // Q1 fermée manuellement pour autoriser openNext
      await pg().sondageQuestion.update({
        where: { id: quiz.questions[0]!.id },
        data: { liveEtat: SondageQuestionLiveEtat.Fermee },
      });
      const q2 = quiz.questions[1]!;
      const g = gate();

      const n1 = openNextLiveQuestion(actor("ADMIN"), quiz.id, {
        afterQuestionsLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));
      const n2 = openNextLiveQuestion(actor("ADMIN2"), quiz.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const r1 = await withBound(n1, CONC_TIMEOUT_MS, "next1");
      const r2 = await withBound(n2, CONC_TIMEOUT_MS, "next2");
      expect([r1, r2].filter((r) => r.applied)).toHaveLength(1);
      expect([r1, r2].some((r) => !r.applied)).toBe(true);

      const etats = await pg().sondageQuestion.findMany({
        where: { sondageId: quiz.id },
        orderBy: { ordre: "asc" },
      });
      expect(etats[1]!.liveEtat).toBe(SondageQuestionLiveEtat.Ouverte);
      expect(etats[1]!.id).toBe(q2.id);
      expect(
        etats.filter((q) => q.liveEtat === SondageQuestionLiveEtat.Ouverte)
      ).toHaveLength(1);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "commande ADMIN2 obsolète après close concurrent ADMIN (ex-Web×mobile)",
    async () => {
      // Historique 1B : Web ADMIN vs mobile PRESID. Périmètre 1C : deux ADMIN.
      const quiz = await createLiveQuiz({
        sujetSuffix: "admin-then-admin2-close",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const g = gate();

      const first = closeLiveQuestion(actor("ADMIN"), quiz.id, q.id, {
        afterQuestionLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));
      const second = closeLiveQuestion(actor("ADMIN2"), quiz.id, q.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const wr = await withBound(first, CONC_TIMEOUT_MS, "admin-close");
      const mr = await withBound(second, CONC_TIMEOUT_MS, "admin2-stale");
      expect(wr.applied).toBe(true);
      expect(wr.quiz.snapshot.questions[0]!.liveEtat).toBe("Fermee");
      expect(mr.applied).toBe(false);
      expect(mr.message).toMatch(/déjà fermé|actualisé/i);
      expect(mr.quiz.snapshot.questions[0]!.liveEtat).toBe("Fermee");
    },
    CONC_TIMEOUT_MS
  );

  it(
    "commande ADMIN obsolète après openNext concurrent ADMIN2 (ex-mobile×Web)",
    async () => {
      // Historique 1B : mobile PRESID vs Web ADMIN. Périmètre 1C : deux ADMIN.
      const quiz = await createLiveQuiz({
        sujetSuffix: "admin2-then-admin-next",
        questionCount: 2,
        firstOpen: false,
      });
      await pg().sondageQuestion.update({
        where: { id: quiz.questions[0]!.id },
        data: { liveEtat: SondageQuestionLiveEtat.Fermee },
      });
      const g = gate();

      const first = openNextLiveQuestion(actor("ADMIN2"), quiz.id, {
        afterQuestionsLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));
      const second = openNextLiveQuestion(actor("ADMIN"), quiz.id);
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const mr = await withBound(first, CONC_TIMEOUT_MS, "admin2-next");
      const wr = await withBound(second, CONC_TIMEOUT_MS, "admin-stale-next");
      expect(mr.applied).toBe(true);
      expect(wr.applied).toBe(false);
      expect(wr.message).toMatch(/ouverte|suivante|actualis|attente/i);
      const ouvertes = await pg().sondageQuestion.count({
        where: {
          sondageId: quiz.id,
          liveEtat: SondageQuestionLiveEtat.Ouverte,
        },
      });
      expect(ouvertes).toBe(1);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "révélation concurrente avec transition incompatible (reveal pendant Ouverte)",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "reveal-incompat",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;

      const revealP = revealLiveQuestionCorrige(actor("ADMIN"), quiz.id, q.id).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      const revealRes = await withBound(revealP, CONC_TIMEOUT_MS, "reveal-open");
      expect(revealRes.ok).toBe(false);
      if (!revealRes.ok) {
        expect(revealRes.error).toMatchObject({
          message: expect.stringMatching(/Fermez d’abord|fermez/i),
        });
      }
      const etat = await pg().sondageQuestion.findUnique({ where: { id: q.id } });
      expect(etat?.liveEtat).toBe(SondageQuestionLiveEtat.Ouverte);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "closeLiveQuiz concurrent avec soumission : clôture gagne → 0 écriture",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "close-quiz-x-submit",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const opt = q.options.find((o) => o.estCorrecte)!;
      const g = gate();

      const closeP = closeLiveQuiz(actor("ADMIN"), quiz.id, {
        afterQuestionLocked: () => g.wait,
      });
      await new Promise((r) => setTimeout(r, 150));
      const submitP = submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q.id, optionId: opt.id }],
        mode: "partial",
      }).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      await new Promise((r) => setTimeout(r, 200));
      g.release();

      const cr = await withBound(closeP, CONC_TIMEOUT_MS, "closeLiveQuiz");
      expect(cr.applied).toBe(true);
      const sr = await withBound(submitP, CONC_TIMEOUT_MS, "submit-vs-closeQuiz");
      expect(sr.ok).toBe(false);

      const items = await pg().sondageReponseItem.count({
        where: { questionId: q.id },
      });
      const status = await pg().sondage.findUnique({
        where: { id: quiz.id },
        select: { status: true },
      });
      expect(items).toBe(0);
      expect(status?.status).toBe(SondageStatus.Cloture);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "openNext refuse (applied=false) si une question est encore ouverte",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "open-next",
        questionCount: 2,
        firstOpen: true,
      });
      const q1 = quiz.questions[0]!;

      const next = await openNextLiveQuestion(actor("ADMIN"), quiz.id);
      expect(next.applied).toBe(false);
      expect(next.message).toMatch(/ouverte|fermez/i);

      const still = await pg().sondageQuestion.findUnique({
        where: { id: q1.id },
      });
      expect(still?.liveEtat).toBe(SondageQuestionLiveEtat.Ouverte);

      await closeLiveQuestion(actor("ADMIN"), quiz.id, q1.id);
      const snap = await openNextLiveQuestion(actor("ADMIN"), quiz.id);
      expect(snap.applied).toBe(true);
      expect(snap.quiz.snapshot.questionActiveId).toBe(quiz.questions[1]!.id);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "modification de réponse sans doublon (deux soumissions MEMBRE)",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "submit-edit-no-dup",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      const yes = q.options.find((o) => o.estCorrecte)!;
      const no = q.options.find((o) => !o.estCorrecte)!;

      await submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q.id, optionId: yes.id }],
        mode: "partial",
      });
      await submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q.id, optionId: no.id }],
        mode: "partial",
      });

      const items = await pg().sondageReponseItem.findMany({
        where: { questionId: q.id },
      });
      const reponses = await pg().sondageReponse.findMany({
        where: { sondageId: quiz.id },
      });
      expect(reponses).toHaveLength(1);
      expect(items).toHaveLength(1);
      expect(items[0]!.optionId).toBe(no.id);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "refus PRESID / VICEPR / MEMBRE : aucune mutation de question",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "deny-non-admin",
        questionCount: 1,
        firstOpen: true,
      });
      const q = quiz.questions[0]!;
      for (const role of ["PRESID", "VICEPR", "MEMBRE"] as const) {
        const res = await openLiveQuestion(actor(role), quiz.id, q.id).then(
          (value) => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error })
        );
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ServiceError);
          expect(res.error).toMatchObject({ code: "FORBIDDEN" });
        }
      }
      const etat = await pg().sondageQuestion.findUnique({ where: { id: q.id } });
      expect(etat?.liveEtat).toBe(SondageQuestionLiveEtat.Ouverte);
      const status = await pg().sondage.findUnique({
        where: { id: quiz.id },
        select: { status: true },
      });
      expect(status?.status).toBe(SondageStatus.Ouvert);
    },
    CONC_TIMEOUT_MS
  );

  it(
    "après clôture générale : open / reveal / next / submit refusés sans mutation",
    async () => {
      const quiz = await createLiveQuiz({
        sujetSuffix: "after-global-close",
        questionCount: 2,
        firstOpen: false,
      });
      const q1 = quiz.questions[0]!;
      const q2 = quiz.questions[1]!;
      const opt = q1.options.find((o) => o.estCorrecte)!;

      await pg().sondageQuestion.update({
        where: { id: q1.id },
        data: { liveEtat: SondageQuestionLiveEtat.Fermee },
      });
      await pg().sondage.update({
        where: { id: quiz.id },
        data: { status: SondageStatus.Cloture },
      });

      const openRes = await openLiveQuestion(actor("ADMIN"), quiz.id, q2.id).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      const revealRes = await revealLiveQuestionCorrige(
        actor("ADMIN"),
        quiz.id,
        q1.id
      ).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      const nextRes = await openNextLiveQuestion(actor("ADMIN"), quiz.id).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
      const submitRes = await submitMySurveyAnswers(actor("MEMBRE"), quiz.id, {
        items: [{ questionId: q1.id, optionId: opt.id }],
        mode: "partial",
      }).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );

      expect(openRes.ok).toBe(false);
      expect(revealRes.ok).toBe(false);
      expect(nextRes.ok).toBe(false);
      expect(submitRes.ok).toBe(false);

      const etats = await pg().sondageQuestion.findMany({
        where: { sondageId: quiz.id },
        orderBy: { ordre: "asc" },
      });
      expect(etats[0]!.liveEtat).toBe(SondageQuestionLiveEtat.Fermee);
      expect(etats[1]!.liveEtat).toBe(SondageQuestionLiveEtat.EnAttente);
      const items = await pg().sondageReponseItem.count({
        where: { questionId: q1.id },
      });
      expect(items).toBe(0);
      const status = await pg().sondage.findUnique({
        where: { id: quiz.id },
        select: { status: true },
      });
      expect(status?.status).toBe(SondageStatus.Cloture);
    },
    CONC_TIMEOUT_MS
  );
});

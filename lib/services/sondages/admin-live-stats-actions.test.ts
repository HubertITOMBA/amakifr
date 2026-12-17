import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@prisma/client";

const {
  auth,
  sondageFindUnique,
  questionFindFirst,
  adherentFindMany,
  adherentCount,
  reponseFindMany,
  itemFindMany,
  userFindUnique,
} = vi.hoisted(() => ({
  auth: vi.fn(),
  sondageFindUnique: vi.fn(),
  questionFindFirst: vi.fn(),
  adherentFindMany: vi.fn(),
  adherentCount: vi.fn(),
  reponseFindMany: vi.fn(),
  itemFindMany: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: userFindUnique },
    sondage: { findUnique: sondageFindUnique },
    sondageQuestion: { findFirst: questionFindFirst },
    adherent: { findMany: adherentFindMany, count: adherentCount },
    sondageReponse: { findMany: reponseFindMany },
    sondageReponseItem: { findMany: itemFindMany },
  },
}));

vi.mock("@/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  getSondageLiveQuestionResponseStats,
  getSondageParticipationAdmin,
} from "@/actions/sondages";

function session(role: UserRole, id = "admin-1") {
  return { user: { id, role, status: "Actif" } };
}

function mockAdminActif(id = "admin-1") {
  userFindUnique.mockResolvedValue({
    id,
    role: UserRole.ADMIN,
    status: "Actif",
  });
}

describe("getSondageLiveQuestionResponseStats — gardes", () => {
  beforeEach(() => {
    auth.mockReset();
    sondageFindUnique.mockReset();
    questionFindFirst.mockReset();
    adherentCount.mockReset();
    itemFindMany.mockReset();
    userFindUnique.mockReset();
  });

  it("refuse non authentifié / non ADMIN", async () => {
    auth.mockResolvedValue(null);
    const a = await getSondageLiveQuestionResponseStats("s1", "q1");
    expect(a.success).toBe(false);
    auth.mockResolvedValue(session(UserRole.MEMBRE));
    const b = await getSondageLiveQuestionResponseStats("s1", "q1");
    expect(b.success).toBe(false);
    expect(sondageFindUnique).not.toHaveBeenCalled();
  });

  it("refuse ADMIN inactif (session ancienne)", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    userFindUnique.mockResolvedValue({
      id: "admin-1",
      role: UserRole.ADMIN,
      status: "Inactif",
    });
    const res = await getSondageLiveQuestionResponseStats("s1", "q1");
    expect(res.success).toBe(false);
    expect(sondageFindUnique).not.toHaveBeenCalled();
  });

  it("autorise ADMIN actif sans fiche", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({
      id: "s1",
      modeEnDirect: true,
      kind: "Quiz",
    });
    questionFindFirst.mockResolvedValue({
      id: "q1",
      options: [],
    });
    adherentCount.mockResolvedValue(0);
    itemFindMany.mockResolvedValue([]);
    const res = await getSondageLiveQuestionResponseStats("s1", "q1");
    expect(res.success).toBe(true);
  });

  it("refuse PRESID / VICEPR / MEMBRE", async () => {
    for (const role of [UserRole.PRESID, UserRole.VICEPR, UserRole.MEMBRE]) {
      auth.mockResolvedValue(session(role, `u-${role}`));
      userFindUnique.mockResolvedValue({
        id: `u-${role}`,
        role,
        status: "Actif",
      });
      const res = await getSondageLiveQuestionResponseStats("s1", "q1");
      expect(res.success).toBe(false);
    }
    expect(sondageFindUnique).not.toHaveBeenCalled();
  });

  it("refuse identifiants invalides", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    const res = await getSondageLiveQuestionResponseStats("", "");
    expect(res.success).toBe(false);
    expect(sondageFindUnique).not.toHaveBeenCalled();
  });

  it("refuse une question d’un autre questionnaire", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({
      id: "s1",
      modeEnDirect: true,
      kind: "Quiz",
    });
    questionFindFirst.mockResolvedValue(null);
    const res = await getSondageLiveQuestionResponseStats("s1", "q-other");
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/introuvable/i);
  });

  it("refuse un sondage classique", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({
      id: "s1",
      modeEnDirect: false,
      kind: "Sondage",
    });
    const res = await getSondageLiveQuestionResponseStats("s1", "q1");
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/en direct/i);
  });
});

describe("getSondageParticipationAdmin — liveQuestionId", () => {
  beforeEach(() => {
    auth.mockReset();
    sondageFindUnique.mockReset();
    questionFindFirst.mockReset();
    adherentFindMany.mockReset();
    reponseFindMany.mockReset();
    itemFindMany.mockReset();
    userFindUnique.mockReset();
  });

  it("refuse un liveQuestionId étranger", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({
      id: "s1",
      sujet: "Q",
      modeEnDirect: true,
    });
    questionFindFirst.mockResolvedValue(null);
    const res = await getSondageParticipationAdmin("s1", {
      liveQuestionId: "q-other",
    });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/n’appartient pas/i);
    expect(adherentFindMany).not.toHaveBeenCalled();
  });

  it("totalReponses ne compte que les répondants éligibles (13 éligibles, 1 réponse éligible + 1 inactive)", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({
      id: "s1",
      sujet: "Q",
      modeEnDirect: false,
    });
    // La requête adhérent filtre déjà les comptes actifs : 13 éligibles.
    adherentFindMany.mockResolvedValue(
      Array.from({ length: 13 }, (_, i) => ({
        id: `a${i}`,
        firstname: `Prénom${i}`,
        lastname: `Nom${i}`,
        civility: null,
        User: { email: `a${i}@exemple.fr` },
      }))
    );
    // 2 réponses en base : a0 (éligible) et « inactif-1 » (compte désactivé).
    const now = new Date("2026-11-20T10:00:00Z");
    reponseFindMany.mockResolvedValue([
      { id: "r1", adherentId: "a0", soumiseLe: now, modifieLe: now },
      { id: "r2", adherentId: "inactif-1", soumiseLe: now, modifieLe: now },
    ]);

    const res = await getSondageParticipationAdmin("s1");
    expect(res.success).toBe(true);
    expect(res.data?.totalActifs).toBe(13);
    expect(res.data?.totalReponses).toBe(1);
    expect(res.data?.participants).toHaveLength(13);
    expect(res.data?.participants.filter((p) => p.aRepondu)).toHaveLength(1);
    expect(
      res.data?.participants.some((p) => p.adherentId === "inactif-1")
    ).toBe(false);
  });

  it("effectif éligible nul : 0 / 0 sans erreur", async () => {
    auth.mockResolvedValue(session(UserRole.ADMIN));
    mockAdminActif();
    sondageFindUnique.mockResolvedValue({ id: "s1", sujet: "Q", modeEnDirect: false });
    adherentFindMany.mockResolvedValue([]);
    const now = new Date("2026-11-20T10:00:00Z");
    reponseFindMany.mockResolvedValue([
      { id: "r2", adherentId: "inactif-1", soumiseLe: now, modifieLe: now },
    ]);
    const res = await getSondageParticipationAdmin("s1");
    expect(res.success).toBe(true);
    expect(res.data?.totalActifs).toBe(0);
    expect(res.data?.totalReponses).toBe(0);
  });
});

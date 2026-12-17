import { beforeEach, describe, expect, it, vi } from "vitest";
import { SondageKind, SondageStatus, UserStatus } from "@prisma/client";
import { WEB_LIVE_SUBMIT_REFUSED } from "@/lib/sondages-web-adherent-live";

const {
  auth,
  userFindUnique,
  sondageFindUnique,
  reponseFindUnique,
  reponseCreate,
  reponseUpdate,
  itemDeleteMany,
  queryRaw,
  transaction,
} = vi.hoisted(() => {
  const sondageFindUnique = vi.fn();
  const reponseFindUnique = vi.fn();
  const reponseCreate = vi.fn();
  const reponseUpdate = vi.fn();
  const itemDeleteMany = vi.fn();
  const queryRaw = vi.fn();
  const transaction = vi.fn();
  return {
    auth: vi.fn(),
    userFindUnique: vi.fn(),
    sondageFindUnique,
    reponseFindUnique,
    reponseCreate,
    reponseUpdate,
    itemDeleteMany,
    queryRaw,
    transaction,
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: userFindUnique },
    sondage: { findUnique: sondageFindUnique },
    sondageReponse: {
      findUnique: reponseFindUnique,
      create: reponseCreate,
      update: reponseUpdate,
    },
    sondageReponseItem: { deleteMany: itemDeleteMany },
    $queryRaw: queryRaw,
    $transaction: transaction,
  },
}));

vi.mock("@/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  getSondageForAdherent,
  submitSondageReponse,
} from "@/actions/sondages";

function mockAdherentActif() {
  auth.mockResolvedValue({ user: { id: "u1", role: "MEMBRE", status: "Actif" } });
  userFindUnique.mockResolvedValue({
    status: UserStatus.Actif,
    adherent: { id: "adh-1", firstname: "A", lastname: "B" },
  });
}

function baseLiveSondage(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  const debut = new Date(now.getTime() - 86400000);
  const fin = new Date(now.getTime() + 86400000);
  return {
    id: "s-live",
    sujet: "Quiz live test",
    introduction: "Intro secrète",
    conclusion: "Conclusion secrète",
    dateDebut: debut,
    dateFin: fin,
    status: SondageStatus.Ouvert,
    kind: SondageKind.Quiz,
    modeEnDirect: true,
    resultatsVisiblesAdherents: false,
    corrigeVisiblesAdherents: false,
    sourceId: null,
    createdAt: debut,
    updatedAt: debut,
    CreatedBy: { id: "admin", name: "Admin", email: "a@t.test" },
    _count: { reponses: 2 },
    questions: [
      {
        id: "q1",
        ordre: 0,
        section: null,
        libelle: "Question future ?",
        type: "ChoixUnique",
        obligatoire: true,
        maxSelections: null,
        minCaracteres: null,
        maxCaracteres: null,
        liveEtat: "EnAttente",
        explication: "Ne pas divulguer",
        options: [
          {
            id: "o1",
            ordre: 0,
            libelle: "A",
            permetTexteLibre: false,
            estCorrecte: true,
          },
          {
            id: "o2",
            ordre: 1,
            libelle: "B",
            permetTexteLibre: false,
            estCorrecte: false,
          },
        ],
        lignesMatrice: [],
      },
    ],
    ...overrides,
  };
}

describe("WEB-LIVE-01 — getSondageForAdherent", () => {
  beforeEach(() => {
    auth.mockReset();
    userFindUnique.mockReset();
    sondageFindUnique.mockReset();
    reponseFindUnique.mockReset();
  });

  it("refuse non authentifié / sans fiche", async () => {
    auth.mockResolvedValue(null);
    const a = await getSondageForAdherent("s-live");
    expect(a.success).toBe(false);
    expect(sondageFindUnique).not.toHaveBeenCalled();

    mockAdherentActif();
    userFindUnique.mockResolvedValue({ status: UserStatus.Actif, adherent: null });
    const b = await getSondageForAdherent("s-live");
    expect(b.success).toBe(false);
  });

  it.each([
    ["avant ouverture", { questions: [{ ...baseLiveSondage().questions[0], liveEtat: "EnAttente" }] }],
    ["question ouverte", { questions: [{ ...baseLiveSondage().questions[0], liveEtat: "Ouverte" }] }],
    ["question fermée", { questions: [{ ...baseLiveSondage().questions[0], liveEtat: "Fermee" }] }],
    ["corrigé révélé", { questions: [{ ...baseLiveSondage().questions[0], liveEtat: "CorrigeRevele" }] }],
  ])("live %s : stub sans données interdites", async (_label, overrides) => {
    mockAdherentActif();
    sondageFindUnique.mockResolvedValue(baseLiveSondage(overrides));
    const res = await getSondageForAdherent("s-live");
    expect(res.success).toBe(true);
    expect(res.data?.modeEnDirect).toBe(true);
    expect(res.data?.questions).toEqual([]);
    expect(res.data?.maReponse).toBeNull();
    expect(res.data?.synthesePersonnelle).toBeNull();
    expect(res.data?.corrigePublie).toBe(false);
    expect(res.data?.introduction).toBeNull();
    expect(res.data?.conclusion).toBeNull();
    expect(res.data?.modifiable).toBe(false);
    expect(reponseFindUnique).not.toHaveBeenCalled();
    const json = JSON.stringify(res.data);
    expect(json).not.toMatch(/Question future|Ne pas divulguer|estCorrecte/);
  });

  it("live clôturé avec publications : toujours stub sans corrigé/synthèse", async () => {
    mockAdherentActif();
    const past = new Date("2020-01-01T00:00:00.000Z");
    sondageFindUnique.mockResolvedValue(
      baseLiveSondage({
        status: SondageStatus.Cloture,
        dateDebut: past,
        dateFin: past,
        resultatsVisiblesAdherents: true,
        corrigeVisiblesAdherents: true,
      })
    );
    const res = await getSondageForAdherent("s-live");
    expect(res.success).toBe(true);
    expect(res.data?.questions).toEqual([]);
    expect(res.data?.synthesePersonnelle).toBeNull();
    expect(res.data?.corrigePublie).toBe(false);
    expect(res.data?.webLiveMessage).toContain("consultation");
    expect(reponseFindUnique).not.toHaveBeenCalled();
  });

  it("sondage classique : conserve le chargement des questions", async () => {
    mockAdherentActif();
    const classic = baseLiveSondage({
      modeEnDirect: false,
      kind: SondageKind.Sondage,
      sujet: "Sondage classique",
    });
    sondageFindUnique.mockResolvedValue(classic);
    reponseFindUnique.mockResolvedValue(null);
    const res = await getSondageForAdherent("s-live");
    expect(res.success).toBe(true);
    expect(res.data?.modeEnDirect).toBe(false);
    expect(res.data?.questions?.length).toBe(1);
    expect(reponseFindUnique).toHaveBeenCalled();
  });
});

describe("WEB-LIVE-01 — submitSondageReponse", () => {
  beforeEach(() => {
    auth.mockReset();
    userFindUnique.mockReset();
    sondageFindUnique.mockReset();
    transaction.mockReset();
    queryRaw.mockReset();
    reponseCreate.mockReset();
    reponseUpdate.mockReset();
    itemDeleteMany.mockReset();
  });

  it("refuse Quiz en direct avant toute mutation (question ouverte)", async () => {
    mockAdherentActif();
    sondageFindUnique.mockResolvedValue(
      baseLiveSondage({
        questions: [{ ...baseLiveSondage().questions[0], liveEtat: "Ouverte" }],
      })
    );
    const res = await submitSondageReponse({
      sondageId: "s-live",
      items: [{ questionId: "q1", optionId: "o1" }],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe(WEB_LIVE_SUBMIT_REFUSED);
    expect(transaction).not.toHaveBeenCalled();
    expect(reponseCreate).not.toHaveBeenCalled();
    expect(itemDeleteMany).not.toHaveBeenCalled();
  });

  it("refuse après clôture live sans mutation", async () => {
    mockAdherentActif();
    const past = new Date("2020-01-01T00:00:00.000Z");
    sondageFindUnique.mockResolvedValue(
      baseLiveSondage({
        status: SondageStatus.Cloture,
        dateDebut: past,
        dateFin: past,
      })
    );
    const res = await submitSondageReponse({
      sondageId: "s-live",
      items: [{ questionId: "q1", optionId: "o1" }],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe(WEB_LIVE_SUBMIT_REFUSED);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuse indépendamment du payload client (items inventés)", async () => {
    mockAdherentActif();
    sondageFindUnique.mockResolvedValue(baseLiveSondage());
    const res = await submitSondageReponse({
      sondageId: "s-live",
      items: [
        { questionId: "q-hack", optionId: "o-hack", texteLibre: "x" },
      ],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe(WEB_LIVE_SUBMIT_REFUSED);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuse en transaction si modeEnDirect bascule après le 1er contrôle", async () => {
    mockAdherentActif();
    // Premier find : pas encore live
    sondageFindUnique.mockResolvedValueOnce(
      baseLiveSondage({ modeEnDirect: false, kind: SondageKind.Sondage })
    );
    transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        $queryRaw: queryRaw.mockResolvedValue([{ id: "s-live" }]),
        sondage: {
          findUnique: vi.fn().mockResolvedValue({
            modeEnDirect: true,
            status: SondageStatus.Ouvert,
            dateDebut: new Date(),
            dateFin: new Date(Date.now() + 86400000),
          }),
        },
        sondageReponse: {
          findUnique: reponseFindUnique,
          create: reponseCreate,
          update: reponseUpdate,
        },
        sondageReponseItem: { deleteMany: itemDeleteMany },
      };
      return fn(tx);
    });

    const res = await submitSondageReponse({
      sondageId: "s-live",
      items: [{ questionId: "q1", optionId: "o1" }],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe(WEB_LIVE_SUBMIT_REFUSED);
    expect(reponseCreate).not.toHaveBeenCalled();
    expect(itemDeleteMany).not.toHaveBeenCalled();
  });
});

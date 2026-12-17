import { describe, expect, it } from "vitest";
import { buildSondageSynthese } from "@/lib/sondages-synthese";

const question = {
  id: "q1",
  sondageId: "s1",
  ordre: 0,
  section: null,
  libelle: "Couleur ?",
  type: "ChoixUnique" as const,
  obligatoire: true,
  maxSelections: null,
  minCaracteres: null,
  maxCaracteres: null,
  explication: null,
  liveEtat: "EnAttente" as const,
  createdAt: new Date(),
  updatedAt: new Date(),
  options: [
    {
      id: "o1",
      questionId: "q1",
      ordre: 0,
      libelle: "Bleu",
      permetTexteLibre: false,
      estCorrecte: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ],
  lignesMatrice: [],
};

describe("buildSondageSynthese — résultats historiques", () => {
  it("conserve toutes les réponses, sans mélange avec un effectif actuel", () => {
    const synthese = buildSondageSynthese({
      sondageId: "s1",
      sujet: "Quiz",
      dateDebut: new Date("2026-01-01"),
      dateFin: new Date("2026-01-31"),
      status: "Cloture",
      totalAdherentsActifs: 99,
      effectifHistoriqueDisponible: false,
      questions: [question],
      reponses: [
        {
          id: "r-actif",
          items: [
            {
              id: "i1",
              reponseId: "r-actif",
              questionId: "q1",
              optionId: "o1",
              ligneMatriceId: null,
              texteLibre: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        },
        {
          id: "r-inactif",
          items: [
            {
              id: "i2",
              reponseId: "r-inactif",
              questionId: "q1",
              optionId: "o1",
              ligneMatriceId: null,
              texteLibre: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        },
      ],
    });
    expect(synthese.totalReponses).toBe(2);
    expect(synthese.questions[0].participations).toBe(2);
    expect(synthese.questions[0].choix?.[0].count).toBe(2);
    expect(synthese.effectifHistoriqueDisponible).toBe(false);
    expect(synthese.tauxParticipation).toBeNull();
    expect(synthese.totalAdherentsActifs).toBe(0);
  });
});

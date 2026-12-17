import { describe, expect, it } from "vitest";
import {
  formatLivePilotOpenQuestionLabel,
  formatLivePilotQuestionProgress,
  livePilotQuestionPosition,
  livePilotQuestionPrefix,
  sortLivePilotQuestionsByOrdre,
} from "@/lib/sondages-live-pilot-display";

type Q = {
  id: string;
  ordre: number;
  liveEtat: string;
  libelle: string;
};

function q(
  partial: Pick<Q, "id" | "ordre"> & Partial<Q>
): Q {
  return {
    liveEtat: "EnAttente",
    libelle: partial.id,
    ...partial,
  };
}

/**
 * Miroir du pilote : numéros dérivés de la liste complète triée
 * (pas d'une sous-liste filtrée par état).
 */
function pilotLabels(questions: Q[]) {
  const sorted = sortLivePilotQuestionsByOrdre(questions);
  const total = sorted.length;
  const ouverte = sorted.find((x) => x.liveEtat === "Ouverte");
  const nextPending = sorted.find(
    (x) => (x.liveEtat ?? "EnAttente") === "EnAttente"
  );
  const focus =
    ouverte ??
    [...sorted]
      .reverse()
      .find((x) => x.liveEtat === "Fermee" || x.liveEtat === "CorrigeRevele") ??
    null;
  const focusPosition = focus
    ? livePilotQuestionPosition(sorted, focus.id)
    : livePilotQuestionPosition(sorted, nextPending?.id);
  const nextPendingPosition = livePilotQuestionPosition(
    sorted,
    nextPending?.id
  );
  return {
    sorted,
    progress: formatLivePilotQuestionProgress(focusPosition, total),
    openLabel: formatLivePilotOpenQuestionLabel(nextPendingPosition),
    prefixes: sorted.map((x) =>
      livePilotQuestionPrefix(livePilotQuestionPosition(sorted, x.id))
    ),
    nextPendingId: nextPending?.id ?? null,
    focusId: focus?.id ?? null,
  };
}

describe("sondages-live-pilot-display — numérotation WEB-01", () => {
  it.each([
    {
      name: "0-based contigu",
      ordres: [0, 1, 2],
    },
    {
      name: "1-based contigu (seed 4E4-bis)",
      ordres: [1, 2, 3],
    },
    {
      name: "non contigu",
      ordres: [0, 3, 7],
    },
  ])("ordres $name → numéros 1,2,3", ({ ordres }) => {
    const questions = ordres.map((ordre, i) =>
      q({ id: `q${i + 1}`, ordre, libelle: `L${i + 1}` })
    );
    const labels = pilotLabels(questions);
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.openLabel).toBe("Ouvrir la question 1");
    expect(labels.nextPendingId).toBe("q1");
  });

  it("tri indépendant de l'ordre d'entrée du tableau", () => {
    const questions = [
      q({ id: "c", ordre: 7, libelle: "hiver" }),
      q({ id: "a", ordre: 0, libelle: "paris" }),
      q({ id: "b", ordre: 3, libelle: "sept" }),
    ];
    const labels = pilotLabels(questions);
    expect(labels.sorted.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
    expect(labels.openLabel).toBe("Ouvrir la question 1");
    expect(labels.nextPendingId).toBe("a");
  });

  it("ne mute pas le tableau source", () => {
    const source = [
      q({ id: "b", ordre: 2 }),
      q({ id: "a", ordre: 1 }),
    ];
    const before = source.map((x) => x.id);
    sortLivePilotQuestionsByOrdre(source);
    expect(source.map((x) => x.id)).toEqual(before);
  });

  it("id inconnu / vide → pas de numéro fictif", () => {
    const sorted = sortLivePilotQuestionsByOrdre([
      q({ id: "a", ordre: 1 }),
      q({ id: "b", ordre: 2 }),
    ]);
    expect(livePilotQuestionPosition(sorted, "missing")).toBeNull();
    expect(livePilotQuestionPosition(sorted, null)).toBeNull();
    expect(livePilotQuestionPosition(sorted, undefined)).toBeNull();
    expect(livePilotQuestionPrefix(null)).toBeNull();
    expect(livePilotQuestionPrefix(0)).toBeNull();
    expect(formatLivePilotQuestionProgress(null, 3)).toBeNull();
    expect(formatLivePilotQuestionProgress(4, 3)).toBeNull();
    expect(formatLivePilotOpenQuestionLabel(null)).toBeNull();
  });
});

describe("sondages-live-pilot-display — états de diffusion", () => {
  const base = [
    q({ id: "q1", ordre: 1, libelle: "capitale" }),
    q({ id: "q2", ordre: 2, libelle: "semaine" }),
    q({ id: "q3", ordre: 3, libelle: "saison" }),
  ];

  function withEtats(
    e1: string,
    e2: string,
    e3: string
  ): Q[] {
    return [
      { ...base[0], liveEtat: e1 },
      { ...base[1], liveEtat: e2 },
      { ...base[2], liveEtat: e3 },
    ];
  }

  it("1. toutes EnAttente → Question 1 / Ouvrir 1 / Q1-Q3", () => {
    const labels = pilotLabels(withEtats("EnAttente", "EnAttente", "EnAttente"));
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.openLabel).toBe("Ouvrir la question 1");
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
    expect(labels.nextPendingId).toBe("q1");
  });

  it("2. Q1 Ouverte → progress Q1, pas de bouton ouvrir", () => {
    const labels = pilotLabels(withEtats("Ouverte", "EnAttente", "EnAttente"));
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.focusId).toBe("q1");
    expect(labels.nextPendingId).toBe("q2");
    expect(labels.openLabel).toBe("Ouvrir la question 2");
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("3. Q1 Fermee → focus Q1, prochaine Q2", () => {
    const labels = pilotLabels(withEtats("Fermee", "EnAttente", "EnAttente"));
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.focusId).toBe("q1");
    expect(labels.nextPendingId).toBe("q2");
    expect(labels.openLabel).toBe("Ouvrir la question 2");
  });

  it("4. Q1 CorrigeRevele → focus Q1, prochaine Q2", () => {
    const labels = pilotLabels(
      withEtats("CorrigeRevele", "EnAttente", "EnAttente")
    );
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.focusId).toBe("q1");
    expect(labels.nextPendingId).toBe("q2");
  });

  it("5. avant ouverture Q2 (après révélation Q1)", () => {
    const labels = pilotLabels(
      withEtats("CorrigeRevele", "EnAttente", "EnAttente")
    );
    expect(labels.openLabel).toBe("Ouvrir la question 2");
    expect(labels.nextPendingId).toBe("q2");
  });

  it("6. Q2 Ouverte → Question 2 sur 3", () => {
    const labels = pilotLabels(
      withEtats("CorrigeRevele", "Ouverte", "EnAttente")
    );
    expect(labels.progress).toBe("Question 2 sur 3");
    expect(labels.focusId).toBe("q2");
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("7. Q3 Ouverte → Question 3 sur 3", () => {
    const labels = pilotLabels(
      withEtats("CorrigeRevele", "CorrigeRevele", "Ouverte")
    );
    expect(labels.progress).toBe("Question 3 sur 3");
    expect(labels.focusId).toBe("q3");
    expect(labels.nextPendingId).toBeNull();
    expect(labels.openLabel).toBeNull();
  });

  it("8. toutes traitées → pas de prochaine, préfixes stables", () => {
    const labels = pilotLabels(
      withEtats("CorrigeRevele", "CorrigeRevele", "CorrigeRevele")
    );
    expect(labels.progress).toBe("Question 3 sur 3");
    expect(labels.focusId).toBe("q3");
    expect(labels.nextPendingId).toBeNull();
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("9. positions stables même si on filtre les EnAttente (ne pas numéroter sur filtre)", () => {
    const full = withEtats("CorrigeRevele", "Ouverte", "EnAttente");
    const sorted = sortLivePilotQuestionsByOrdre(full);
    const filteredPending = sorted.filter((x) => x.liveEtat === "EnAttente");
    // Erreur historique : numéroter via index dans filteredPending donnerait Q1 pour q3.
    expect(livePilotQuestionPosition(sorted, "q3")).toBe(3);
    expect(livePilotQuestionPosition(filteredPending, "q3")).toBe(1);
    // Le pilote doit utiliser sorted (liste complète).
    const labels = pilotLabels(full);
    expect(labels.prefixes[2]).toBe("Q3");
    expect(labels.openLabel).toBe("Ouvrir la question 3");
  });
});

describe("raccordement helper ↔ libellés du pilote", () => {
  it("documente les libellés produits pour le cas 4E4-bis (ordre 1,2,3)", () => {
    const questions = [
      q({ id: "cmx-a", ordre: 1, libelle: "capitale" }),
      q({ id: "cmx-b", ordre: 2, libelle: "semaine" }),
      q({ id: "cmx-c", ordre: 3, libelle: "saison" }),
    ];
    const labels = pilotLabels(questions);
    // Même chaînes que SondageLivePilotPanel affiche via les helpers.
    expect(labels.progress).toBe("Question 1 sur 3");
    expect(labels.openLabel).toBe("Ouvrir la question 1");
    expect(labels.prefixes).toEqual(["Q1", "Q2", "Q3"]);
    // Cible d'ouverture = première EnAttente (aligné openNextLiveQuestion).
    expect(labels.nextPendingId).toBe("cmx-a");
    expect(labels.nextPendingId).not.toBeNull();
    const openPos = livePilotQuestionPosition(
      labels.sorted,
      labels.nextPendingId
    );
    expect(formatLivePilotOpenQuestionLabel(openPos)).toContain(
      String(openPos)
    );
  });
});

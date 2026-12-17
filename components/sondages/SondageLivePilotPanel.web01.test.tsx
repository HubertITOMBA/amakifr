/**
 * @vitest-environment jsdom
 *
 * Couverture d'intégration WEB-01 : le panneau affiche les libellés
 * issus de `lib/sondages-live-pilot-display` (pas `ordre + 1`).
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SondageLivePilotPanel } from "@/components/sondages/SondageLivePilotPanel";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/actions/sondages", () => ({
  closeSondageLiveQuestion: vi.fn(),
  getSondageLiveQuestionResponseStats: vi.fn(),
  openNextSondageLiveQuestion: vi.fn(),
  revealSondageLiveQuestionCorrige: vi.fn(),
  setSondageModeEnDirect: vi.fn(),
}));

vi.mock("@/lib/sondages-admin-live-stats-poll", () => ({
  createAdminLiveStatsPollController: () => ({
    start: vi.fn(),
    stop: vi.fn(),
    refreshNow: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

afterEach(() => {
  cleanup();
});

describe("SondageLivePilotPanel WEB-01 affichage", () => {
  it("ordre 1,2,3 tous EnAttente → Question 1 / Ouvrir 1 / Q1 Q2 Q3", () => {
    render(
      <SondageLivePilotPanel
        sondageId="quiz-bis"
        modeEnDirect={true}
        status="Ouvert"
        questions={[
          {
            id: "q1",
            ordre: 1,
            libelle: "Quelle est la capitale de la France ?",
            liveEtat: "EnAttente",
          },
          {
            id: "q2",
            ordre: 2,
            libelle: "Combien de jours comporte une semaine complète ?",
            liveEtat: "EnAttente",
          },
          {
            id: "q3",
            ordre: 3,
            libelle: "Quelle saison vient immédiatement après l'automne ?",
            liveEtat: "EnAttente",
          },
        ]}
        onChanged={() => {}}
      />
    );

    expect(screen.getByText("Question 1 sur 3")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Ouvrir la question 1/i })
    ).toBeTruthy();
    // Préfixes dans « Autres questions » (focus null → les 3 y figurent)
    expect(screen.getAllByText("Q1").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Q2").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Q3").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Question 2 sur 3")).toBeNull();
    expect(screen.queryByText(/Ouvrir la question 2/i)).toBeNull();
    expect(screen.queryByText("Q4")).toBeNull();
  });

  it("Q1 Ouverte → Question 1 sur 3 ; Autres Q2 Q3", () => {
    render(
      <SondageLivePilotPanel
        sondageId="quiz-bis"
        modeEnDirect={true}
        status="Ouvert"
        questions={[
          {
            id: "q1",
            ordre: 1,
            libelle: "Capitale",
            liveEtat: "Ouverte",
          },
          {
            id: "q2",
            ordre: 2,
            libelle: "Semaine",
            liveEtat: "EnAttente",
          },
          {
            id: "q3",
            ordre: 7,
            libelle: "Saison",
            liveEtat: "EnAttente",
          },
        ]}
        onChanged={() => {}}
      />
    );

    expect(screen.getByText("Question 1 sur 3")).toBeTruthy();
    expect(screen.getByText("Capitale")).toBeTruthy();
    expect(screen.getByText("Q2")).toBeTruthy();
    expect(screen.getByText("Q3")).toBeTruthy();
    expect(screen.queryByText("Q8")).toBeNull();
  });
});

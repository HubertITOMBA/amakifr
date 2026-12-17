import { describe, expect, it } from "vitest";
import {
  buildWebAdherentLiveQuizStub,
  isWebAdherentLiveQuizBlocked,
  WEB_LIVE_QUIZ_TITLE,
  WEB_LIVE_SUBMIT_REFUSED,
  webLiveQuizAdherentMessage,
} from "@/lib/sondages-web-adherent-live";

describe("sondages-web-adherent-live (WEB-LIVE-01)", () => {
  it("détecte modeEnDirect indépendamment des autres champs", () => {
    expect(isWebAdherentLiveQuizBlocked({ modeEnDirect: true })).toBe(true);
    expect(isWebAdherentLiveQuizBlocked({ modeEnDirect: false })).toBe(false);
    expect(isWebAdherentLiveQuizBlocked({ modeEnDirect: null })).toBe(false);
    expect(isWebAdherentLiveQuizBlocked({})).toBe(false);
  });

  it("adapte le message ouvert vs clôturé", () => {
    expect(webLiveQuizAdherentMessage(false)).toContain("accessible depuis l’application mobile");
    expect(webLiveQuizAdherentMessage(true)).toContain("consultation");
    expect(webLiveQuizAdherentMessage(true)).toContain("application mobile");
  });

  it("stub : aucune donnée interdite (questions, réponses, corrigé, intro)", () => {
    const stub = buildWebAdherentLiveQuizStub({
      id: "s-live",
      sujet: "Quiz réunion",
      dateDebut: new Date("2026-12-01T10:00:00.000Z"),
      dateFin: new Date("2026-12-31T18:00:00.000Z"),
      closed: false,
    });

    expect(stub.modeEnDirect).toBe(true);
    expect(stub.webLiveBlocked).toBe(true);
    expect(stub.modifiable).toBe(false);
    expect(stub.questions).toEqual([]);
    expect(stub.maReponse).toBeNull();
    expect(stub.synthesePersonnelle).toBeNull();
    expect(stub.corrigePublie).toBe(false);
    expect(stub.introduction).toBeNull();
    expect(stub.conclusion).toBeNull();
    expect(stub.webLiveTitle).toBe(WEB_LIVE_QUIZ_TITLE);
    expect(stub.webLiveMessage).toContain("accessible depuis l’application mobile");
    expect(JSON.stringify(stub)).not.toMatch(/estCorrecte|explication|optionId|questionId/);
  });

  it("stub clôturé : message consultation mobile", () => {
    const stub = buildWebAdherentLiveQuizStub({
      id: "s-closed",
      sujet: "Quiz fini",
      dateDebut: new Date("2026-01-01T10:00:00.000Z"),
      dateFin: new Date("2026-01-02T10:00:00.000Z"),
      closed: true,
    });
    expect(stub.webLiveMessage).toContain("consultation");
    expect(stub.questions).toEqual([]);
  });

  it("expose le libellé de refus soumission Web", () => {
    expect(WEB_LIVE_SUBMIT_REFUSED).toContain("application mobile");
  });
});

import { describe, expect, it, vi } from "vitest";
import { TypeNotification, UserStatus } from "@prisma/client";
import {
  dispatchSondagePublicationNotifications,
  isEligibleSondageNotifyRecipient,
  notifySondagePublishedInApp,
  sendSondageInvitationsToActiveAdherents,
  sondageNotificationLien,
  sondagePublicationTitle,
  SONDAGE_NOTIFY_VERIFIED_ROLES,
} from "@/lib/sondages-notifications";
import { notificationLinkToMobileRoute } from "../mobile/src/api/notification-link";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("sondageNotificationLien", () => {
  it("lien canonique /sondages/:id", () => {
    expect(sondageNotificationLien("abc")).toBe("/sondages/abc");
  });

  it("mobile ouvre le questionnaire (pas Animer)", () => {
    expect(notificationLinkToMobileRoute("/sondages/quiz-1")).toBe(
      "/sondages/quiz-1"
    );
  });
});

describe("sondagePublicationTitle", () => {
  it("Nouveau sondage / Nouveau quiz", () => {
    expect(sondagePublicationTitle("Sondage")).toBe("Nouveau sondage");
    expect(sondagePublicationTitle("Quiz")).toBe("Nouveau quiz");
    expect(sondagePublicationTitle(undefined)).toBe("Nouveau sondage");
  });
});

describe("isEligibleSondageNotifyRecipient", () => {
  it.each(SONDAGE_NOTIFY_VERIFIED_ROLES)(
    "inclut %s actif avec fiche adhérent",
    (_role) => {
      expect(
        isEligibleSondageNotifyRecipient({
          status: UserStatus.Actif,
          hasAdherent: true,
        })
      ).toBe(true);
    }
  );

  it("exclut inactif même avec adhérent", () => {
    expect(
      isEligibleSondageNotifyRecipient({
        status: "Inactif",
        hasAdherent: true,
      })
    ).toBe(false);
  });

  it("exclut actif sans fiche adhérent", () => {
    expect(
      isEligibleSondageNotifyRecipient({
        status: UserStatus.Actif,
        hasAdherent: false,
      })
    ).toBe(false);
  });
});

describe("notifySondagePublishedInApp", () => {
  const sondage = {
    id: "quiz-live-fictif-1",
    sujet: "Quiz fiction DEV",
    introduction: null,
    dateDebut: new Date(),
    dateFin: new Date(),
    kind: "Quiz",
  };

  it("titre Nouveau quiz + push simulé", async () => {
    const createNotifications = vi.fn(async (args) => args.userIds.length);
    const pushAfter = vi.fn(async () => undefined);

    const result = await notifySondagePublishedInApp(sondage, {
      listEligibleUserIds: async () => ["actif-ok", "autre-actif"],
      findExistingLiens: async () => new Set(),
      createNotifications,
      pushAfter,
    });

    expect(result.createdCount).toBe(2);
    expect(createNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        titre: "Nouveau quiz",
        lien: "/sondages/quiz-live-fictif-1",
        type: TypeNotification.Systeme,
      })
    );
    expect(pushAfter).toHaveBeenCalledWith(
      ["actif-ok", "autre-actif"],
      expect.objectContaining({ titre: "Nouveau quiz" })
    );
  });

  it("titre Nouveau sondage", async () => {
    const createNotifications = vi.fn(async (args) => args.userIds.length);
    await notifySondagePublishedInApp(
      { ...sondage, kind: "Sondage", id: "sondage-1" },
      {
        listEligibleUserIds: async () => ["u1"],
        findExistingLiens: async () => new Set(),
        createNotifications,
        pushAfter: vi.fn(async () => undefined),
      }
    );
    expect(createNotifications.mock.calls[0]![0].titre).toBe("Nouveau sondage");
  });

  it("exclut destinataires hors public (liste vide)", async () => {
    const createNotifications = vi.fn(async () => 0);
    const pushAfter = vi.fn(async () => undefined);
    const result = await notifySondagePublishedInApp(sondage, {
      listEligibleUserIds: async () => [],
      createNotifications,
      pushAfter,
    });
    expect(result.createdCount).toBe(0);
    expect(createNotifications).not.toHaveBeenCalled();
    expect(pushAfter).not.toHaveBeenCalled();
  });

  it("ne crée pas de doublon à la republication", async () => {
    const createNotifications = vi.fn(async () => 0);
    const pushAfter = vi.fn(async () => undefined);
    const result = await notifySondagePublishedInApp(sondage, {
      listEligibleUserIds: async () => ["actif-ok"],
      findExistingLiens: async () => new Set(["actif-ok"]),
      createNotifications,
      pushAfter,
    });
    expect(result.createdCount).toBe(0);
    expect(result.skippedDuplicateCount).toBe(1);
    expect(pushAfter).not.toHaveBeenCalled();
  });

  it("Sondage / Quiz classique / Quiz en direct : même mécanisme", async () => {
    for (const kind of ["Sondage", "Quiz"] as const) {
      const createNotifications = vi.fn(async (args) => args.userIds.length);
      const pushAfter = vi.fn(async () => undefined);
      const res = await notifySondagePublishedInApp(
        { ...sondage, id: `id-${kind}`, kind, sujet: `${kind} fiction` },
        {
          listEligibleUserIds: async () => ["u1"],
          findExistingLiens: async () => new Set(),
          createNotifications,
          pushAfter,
        }
      );
      expect(res.createdCount).toBe(1);
      expect(createNotifications.mock.calls[0]![0].titre).toMatch(/^Nouveau /);
      expect(pushAfter).toHaveBeenCalledTimes(1);
    }
  });
});

describe("sendSondageInvitationsToActiveAdherents", () => {
  const sondage = {
    id: "sondage-email-1",
    sujet: "Sondage fiction email",
    introduction: null,
    dateDebut: new Date(),
    dateFin: new Date(),
    kind: "Sondage",
  };

  it("passe publicationTitle Nouveau sondage au transport", async () => {
    const sendEmail = vi.fn(async () => true);
    await sendSondageInvitationsToActiveAdherents(sondage, {
      delayMs: 0,
      listRecipients: async () => [
        {
          id: "u1",
          email: "actif@example.test",
          name: "Actif",
          adherent: {
            firstname: "Actif",
            lastname: "Test",
            civility: "Monsieur",
          },
        },
      ],
      sendEmail,
    });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        publicationTitle: "Nouveau sondage",
        kind: "Sondage",
      })
    );
  });

  it("passe Nouveau quiz pour un quiz", async () => {
    const sendEmail = vi.fn(async () => true);
    await sendSondageInvitationsToActiveAdherents(
      { ...sondage, kind: "Quiz", sujet: "Quiz fiction" },
      {
        delayMs: 0,
        listRecipients: async () => [
          {
            id: "u1",
            email: "actif@example.test",
            name: "Actif",
            adherent: { firstname: "A", lastname: "T", civility: null },
          },
        ],
        sendEmail,
      }
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ publicationTitle: "Nouveau quiz", kind: "Quiz" })
    );
  });

  it("compte les échecs email sans throw", async () => {
    const sendEmail = vi.fn(async () => false);
    const result = await sendSondageInvitationsToActiveAdherents(sondage, {
      delayMs: 0,
      listRecipients: async () => [
        {
          id: "u1",
          email: "fail@example.test",
          name: "Fail",
          adherent: { firstname: "F", lastname: "T", civility: null },
        },
      ],
      sendEmail,
    });
    expect(result.failedCount).toBe(1);
  });
});

describe("dispatchSondagePublicationNotifications", () => {
  const base = {
    id: "pub-1",
    sujet: "Pub fiction",
    introduction: null as string | null,
    dateDebut: new Date(),
    dateFin: new Date(),
  };

  it.each([
    { label: "Sondage", kind: "Sondage" as const },
    { label: "Quiz classique", kind: "Quiz" as const },
    { label: "Quiz En direct", kind: "Quiz" as const },
  ])("$label : email + in-app", async ({ kind }) => {
    const sendEmails = vi.fn(async () => ({
      sentCount: 1,
      failedCount: 0,
      skippedCount: 0,
      errors: [] as string[],
    }));
    const notifyInApp = vi.fn(async () => ({
      createdCount: 1,
      skippedDuplicateCount: 0,
      skippedIneligibleCount: 0,
      recipientUserIds: ["u1"],
    }));
    const res = await dispatchSondagePublicationNotifications(
      { ...base, id: `pub-${kind}`, kind },
      { sendEmails, notifyInApp }
    );
    expect(sendEmails).toHaveBeenCalledTimes(1);
    expect(notifyInApp).toHaveBeenCalledTimes(1);
    expect(res.inApp.createdCount).toBe(1);
  });

  it("échec email : in-app + push quand même tentés", async () => {
    const sendEmails = vi.fn(async () => ({
      sentCount: 0,
      failedCount: 2,
      skippedCount: 0,
      errors: ["Échec"],
    }));
    const notifyInApp = vi.fn(async () => ({
      createdCount: 2,
      skippedDuplicateCount: 0,
      skippedIneligibleCount: 0,
      recipientUserIds: ["a", "b"],
    }));
    const res = await dispatchSondagePublicationNotifications(
      { ...base, kind: "Quiz" },
      { sendEmails, notifyInApp }
    );
    expect(notifyInApp).toHaveBeenCalledTimes(1);
    expect(res.email.failedCount).toBe(2);
    expect(res.inApp.createdCount).toBe(2);
  });
});

describe("périmètre publication — service unique", () => {
  it("createSondage / updateSondage : pas d’envoi", () => {
    const src = readFileSync(
      path.join(process.cwd(), "actions/sondages/index.ts"),
      "utf8"
    );
    const createBlock = src.slice(
      src.indexOf("export async function createSondage"),
      src.indexOf("export async function updateSondageDates")
    );
    expect(createBlock).not.toMatch(
      /publishSondageService|dispatchSondagePublicationNotifications|notifySondagePublishedInApp/
    );
    const updateBlock = src.slice(
      src.indexOf("export async function updateSondage("),
      src.indexOf("export async function addQuestionsToSondage")
    );
    expect(updateBlock).not.toMatch(
      /publishSondageService|dispatchSondagePublicationNotifications|notifySondagePublishedInApp/
    );
  });

  it("publishSondage délègue à publishSondageService", () => {
    const src = readFileSync(
      path.join(process.cwd(), "actions/sondages/index.ts"),
      "utf8"
    );
    const publishBlock = src.slice(
      src.indexOf("export async function publishSondage")
    );
    expect(publishBlock).toMatch(/publishSondageService/);
    expect(publishBlock).not.toMatch(/updateMany/);
  });

  it("closeSondage délègue à closeSondageService", () => {
    const src = readFileSync(
      path.join(process.cwd(), "actions/sondages/index.ts"),
      "utf8"
    );
    const closeBlock = src.slice(
      src.indexOf("export async function closeSondage")
    );
    expect(closeBlock).toMatch(/closeSondageService/);
  });

  it("live-pilot n’importe pas les notifications de publication", () => {
    const src = readFileSync(
      path.join(process.cwd(), "lib/services/sondages/live-pilot.ts"),
      "utf8"
    );
    expect(src).not.toMatch(
      /sondages-notifications|notifySondage|dispatchSondage/
    );
  });

  it("publish-and-close-sondage : transition atomique Brouillon → Ouvert", () => {
    const src = readFileSync(
      path.join(
        process.cwd(),
        "lib/services/sondages/publish-and-close-sondage.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/updateMany/);
    expect(src).toMatch(/SondageStatus\.Brouillon/);
    expect(src).toMatch(/dispatchSondagePublicationNotifications/);
  });
});

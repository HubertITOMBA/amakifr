import { db } from "@/lib/db";
import { sendSondageInvitationEmail } from "@/lib/mail";
import { pushAfterInternalNotifications } from "@/lib/services/notifications/push-after-internal-notification";
import { UserStatus, TypeNotification } from "@prisma/client";
import { sondageKindLabel } from "@/lib/sondages";

const EMAIL_DELAY_MS = 2000;

/**
 * Rôles explicitement couverts par la règle « tout compte actif + fiche adhérent »
 * (non exclusif : tout autre rôle Actif avec adhérent est aussi inclus).
 */
export const SONDAGE_NOTIFY_VERIFIED_ROLES = [
  "MEMBRE",
  "ADMIN",
  "PRESID",
  "VICEPR",
  "SECRET",
] as const;

export type SondageNotificationResult = {
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  errors: string[];
};

export type SondageInAppNotifyResult = {
  createdCount: number;
  skippedDuplicateCount: number;
  skippedIneligibleCount: number;
  recipientUserIds: string[];
};

export type SondagePublicationNotifyResult = {
  email: SondageNotificationResult;
  inApp: SondageInAppNotifyResult;
};

type SondageForNotification = {
  id: string;
  sujet: string;
  introduction: string | null;
  dateDebut: Date;
  dateFin: Date;
  kind?: string;
};

type ActiveAdherentRecipient = {
  id: string;
  email: string | null;
  name: string | null;
  adherent: {
    firstname: string;
    lastname: string;
    civility: string | null;
  } | null;
};

export type SondageEmailDeps = {
  listRecipients?: () => Promise<ActiveAdherentRecipient[]>;
  sendEmail?: typeof sendSondageInvitationEmail;
  /** Délai entre emails (0 en tests). */
  delayMs?: number;
};

export type SondageNotifyDeps = {
  listEligibleUserIds?: () => Promise<string[]>;
  findExistingLiens?: (
    userIds: string[],
    lien: string
  ) => Promise<Set<string>>;
  createNotifications?: (args: {
    userIds: string[];
    titre: string;
    message: string;
    lien: string;
    type: TypeNotification;
  }) => Promise<number>;
  pushAfter?: typeof pushAfterInternalNotifications;
};

export type SondagePublicationNotifyDeps = {
  sendEmails?: (
    sondage: SondageForNotification
  ) => Promise<SondageNotificationResult>;
  notifyInApp?: (
    sondage: SondageForNotification
  ) => Promise<SondageInAppNotifyResult>;
};

/**
 * Lien canonique notification → questionnaire (Web / mobile).
 */
export function sondageNotificationLien(sondageId: string): string {
  return `/sondages/${sondageId}`;
}

/**
 * Titre de publication selon le type (email + in-app + push).
 *
 * @param kind - Sondage | Quiz
 */
export function sondagePublicationTitle(
  kind: string | null | undefined
): "Nouveau sondage" | "Nouveau quiz" {
  return kind === "Quiz" ? "Nouveau quiz" : "Nouveau sondage";
}

/**
 * Critère destinataire in-app / push : actif + fiche adhérent, tout rôle.
 *
 * @param user - Statut et présence d’adhérent
 */
export function isEligibleSondageNotifyRecipient(user: {
  status: string;
  hasAdherent: boolean;
}): boolean {
  return user.status === UserStatus.Actif && user.hasAdherent;
}

/**
 * Adhérents actifs (toute rôle) avec fiche adhérent et email — canal email.
 */
export async function getActiveAdherentsWithEmail() {
  const users = await db.user.findMany({
    where: {
      status: UserStatus.Actif,
      adherent: { isNot: null },
    },
    select: {
      id: true,
      email: true,
      name: true,
      adherent: {
        select: {
          firstname: true,
          lastname: true,
          civility: true,
        },
      },
    },
  });

  return users.filter((user) => user.email && user.email.trim().length > 0);
}

/**
 * Identifiants utilisateurs éligibles à la notif in-app / push
 * (actifs + fiche adhérent, tous rôles).
 */
export async function listSondageNotifyEligibleUserIds(): Promise<string[]> {
  const users = await db.user.findMany({
    where: {
      status: UserStatus.Actif,
      adherent: { isNot: null },
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

function formatUserName(user: {
  name: string | null;
  adherent: {
    firstname: string;
    lastname: string;
    civility: string | null;
  } | null;
}): string {
  if (user.adherent) {
    const full =
      `${user.adherent.civility || ""} ${user.adherent.firstname} ${user.adherent.lastname}`.trim();
    if (full) return full;
  }
  return user.name?.trim() || "Adhérent";
}

/**
 * Envoie l'invitation email au sondage/quiz à tous les adhérents actifs.
 * (Canal email distinct de la notification in-app / push.)
 *
 * @param sondage - Campagne publiée
 * @param deps - Injectables (destinataires fictifs, transport email simulé)
 */
export async function sendSondageInvitationsToActiveAdherents(
  sondage: SondageForNotification,
  deps: SondageEmailDeps = {}
): Promise<SondageNotificationResult> {
  const listRecipients = deps.listRecipients ?? getActiveAdherentsWithEmail;
  const sendEmail = deps.sendEmail ?? sendSondageInvitationEmail;
  const delayMs = deps.delayMs ?? EMAIL_DELAY_MS;
  const publicationTitle = sondagePublicationTitle(sondage.kind);
  const kindLabel = sondageKindLabel(sondage.kind);

  const users = await listRecipients();
  const result: SondageNotificationResult = {
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  if (users.length === 0) {
    return result;
  }

  const sondageUrl = `${process.env.NEXT_PUBLIC_APP_URL || ""}/sondages/${sondage.id}`.replace(
    ":9050",
    ""
  );

  for (let i = 0; i < users.length; i++) {
    const user = users[i]!;
    if (!user.email?.trim()) {
      result.skippedCount++;
      continue;
    }
    try {
      const sent = await sendEmail({
        email: user.email,
        userName: formatUserName(user),
        sondageSujet: sondage.sujet,
        sondageIntroduction: sondage.introduction,
        dateDebut: sondage.dateDebut,
        dateFin: sondage.dateFin,
        sondageUrl,
        kind: sondage.kind,
        publicationTitle,
        kindLabel,
      });

      if (sent) {
        result.sentCount++;
      } else {
        result.failedCount++;
        result.errors.push(`Échec pour ${user.email}`);
      }
    } catch (error) {
      result.failedCount++;
      const message = error instanceof Error ? error.message : "Erreur inconnue";
      result.errors.push(`Erreur pour ${user.email}: ${message}`);
      console.error(`Erreur envoi sondage à ${user.email}:`, error);
    }

    if (i < users.length - 1 && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return result;
}

/**
 * Notification in-app + push à la première publication.
 * Déduplique par lien `/sondages/:id` (republication / questions suivantes = 0 doublon).
 *
 * @param sondage - Campagne publiée (kind optionnel pour libellé)
 * @param deps - Injectables pour tests (destinataires fictifs, push simulé)
 */
export async function notifySondagePublishedInApp(
  sondage: SondageForNotification,
  deps: SondageNotifyDeps = {}
): Promise<SondageInAppNotifyResult> {
  const lien = sondageNotificationLien(sondage.id);
  const titre = sondagePublicationTitle(sondage.kind);
  const kindLabel = sondageKindLabel(sondage.kind);
  const message = `${kindLabel} : « ${sondage.sujet} ». Ouvrez pour participer.`;

  const listEligible =
    deps.listEligibleUserIds ?? listSondageNotifyEligibleUserIds;
  const eligibleIds = await listEligible();

  if (eligibleIds.length === 0) {
    return {
      createdCount: 0,
      skippedDuplicateCount: 0,
      skippedIneligibleCount: 0,
      recipientUserIds: [],
    };
  }

  const findExisting =
    deps.findExistingLiens ??
    (async (userIds: string[], link: string) => {
      const existing = await db.notification.findMany({
        where: {
          userId: { in: userIds },
          lien: link,
        },
        select: { userId: true },
      });
      return new Set(existing.map((n) => n.userId));
    });

  const already = await findExisting(eligibleIds, lien);
  const toCreate = eligibleIds.filter((id) => !already.has(id));

  if (toCreate.length === 0) {
    return {
      createdCount: 0,
      skippedDuplicateCount: already.size,
      skippedIneligibleCount: 0,
      recipientUserIds: [],
    };
  }

  const createMany =
    deps.createNotifications ??
    (async (args) => {
      const res = await db.notification.createMany({
        data: args.userIds.map((userId) => ({
          userId,
          type: args.type,
          titre: args.titre,
          message: args.message,
          lien: args.lien,
          lue: false,
        })),
      });
      return res.count;
    });

  const createdCount = await createMany({
    userIds: toCreate,
    titre,
    message,
    lien,
    type: TypeNotification.Systeme,
  });

  const push = deps.pushAfter ?? pushAfterInternalNotifications;
  void push(toCreate, { titre, message, lien }).catch(() => {
    /* best-effort */
  });

  return {
    createdCount,
    skippedDuplicateCount: already.size,
    skippedIneligibleCount: 0,
    recipientUserIds: toCreate,
  };
}

/**
 * Orchestration 1ʳᵉ publication : email puis in-app + push.
 * Un échec email n’empêche pas la tentative in-app / push.
 *
 * @param sondage - Campagne venant de passer en Ouvert
 * @param deps - Injectables pour tests
 */
export async function dispatchSondagePublicationNotifications(
  sondage: SondageForNotification,
  deps: SondagePublicationNotifyDeps = {}
): Promise<SondagePublicationNotifyResult> {
  const sendEmails =
    deps.sendEmails ??
    ((s: SondageForNotification) => sendSondageInvitationsToActiveAdherents(s));
  const notifyInApp =
    deps.notifyInApp ??
    ((s: SondageForNotification) => notifySondagePublishedInApp(s));

  const email = await sendEmails(sondage);
  const inApp = await notifyInApp(sondage);
  return { email, inApp };
}

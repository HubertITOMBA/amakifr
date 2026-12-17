import { UserStatus } from "@prisma/client";

/**
 * Population éligible aux Quiz / sondages (décision Hubert 13/12/2026) :
 * compte **Actif** + **fiche adhérent**, sans filtre de rôle.
 *
 * Distinct du **pilotage** (ADMIN actif uniquement, fiche facultative).
 * Les réponses d’adhérents devenus inactifs restent en base mais hors
 * indicateurs de participation **courante**.
 */

/**
 * Filtre Prisma `User` : actifs disposant d’une fiche adhérent.
 */
export function sondageParticipantEligibleUserWhere() {
  return {
    status: UserStatus.Actif,
    adherent: { isNot: null },
  };
}

/**
 * Filtre Prisma `Adherent` : utilisateur lié encore actif.
 */
export function sondageParticipantEligibleAdherentWhere() {
  return {
    User: { status: UserStatus.Actif },
  };
}

/** @deprecated alias — même règle que `sondageParticipantEligibleAdherentWhere`. */
export function adminParticipationEligibleAdherentWhere() {
  return sondageParticipantEligibleAdherentWhere();
}

/**
 * True si le compte peut participer (statut + fiche).
 */
export function isSondageParticipantEligible(user: {
  status?: string | null;
  hasAdherent?: boolean | null;
}): boolean {
  const actif =
    user.status === UserStatus.Actif || user.status === "Actif";
  if (!actif) return false;
  if (user.hasAdherent === false) return false;
  return true;
}

/**
 * True si le compte peut piloter un Quiz en direct (ADMIN actif).
 */
export function isSondageLivePilotEligible(user: {
  status?: string | null;
  role?: string | null;
}): boolean {
  const actif =
    user.status === UserStatus.Actif || user.status === "Actif";
  return actif && user.role === "ADMIN";
}

import { z } from "zod";
import type { AuthContext } from "@/lib/auth-context";
import { db } from "@/lib/db";
import { ServiceError } from "@/lib/service-error";
import {
  getSondageStatutEffectif,
  isQuestionLiveOuverte,
  isSondageModifiable,
  sondageQuestionLiveEtatLabel,
} from "@/lib/sondages";
import {
  livePilotQuestionPosition,
  sortLivePilotQuestionsByOrdre,
} from "@/lib/sondages-live-pilot-display";
import {
  Prisma,
  SondageKind,
  SondageQuestionLiveEtat,
  SondageStatus,
} from "@prisma/client";

const IdSchema = z.object({
  sondageId: z.string().min(1),
  questionId: z.string().min(1).optional(),
});

type LiveQuestionRow = {
  id: string;
  ordre: number;
  libelle: string;
  liveEtat: SondageQuestionLiveEtat;
};

type LiveQuizLoaded = {
  id: string;
  sujet: string;
  status: SondageStatus;
  kind: SondageKind;
  modeEnDirect: boolean;
  dateDebut: Date;
  dateFin: Date;
  questions: LiveQuestionRow[];
};

export type LivePilotSnapshot = ReturnType<typeof buildLivePilotSnapshot>;

export type LivePilotQuizDto = {
  id: string;
  sujet: string;
  status: SondageStatus;
  /** Statut effectif (dates incluses) — Cloture si échéance dépassée. */
  statutEffectif: SondageStatus;
  modeEnDirect: boolean;
  modifiable: boolean;
  snapshot: LivePilotSnapshot;
};

export type LivePilotCommandResult = {
  /** true si cette commande a effectué la transition */
  applied: boolean;
  /** Message à afficher (succès ou conflit concurrent) */
  message: string;
  quiz: LivePilotQuizDto;
};

/**
 * Hooks de test uniquement (barrières déterministes).
 * Inactifs en production : aucun appelant métier ne les passe.
 * Les barrières s’exécutent après `FOR UPDATE` sur la ligne sondage,
 * avant la mutation d’état (même sémantique de sérialisation que le tip,
 * granularité verrou = sondage côté WIP).
 */
export type LivePilotOpts = {
  /**
   * Après verrou sondage, avant mutation (fermeture / révélation).
   * Nom historique tip : verrou question.
   */
  afterQuestionLocked?: () => Promise<void>;
  /**
   * Après verrou sondage, avant mutation (ouverture / openNext).
   * Nom historique tip : verrou multi-questions.
   */
  afterQuestionsLocked?: () => Promise<void>;
};

export type LivePilotListItemDto = {
  id: string;
  sujet: string;
  status: SondageStatus;
  statutEffectif: SondageStatus;
  pilotable: boolean;
  questionCount: number;
  focus: {
    ordre: number;
    libelle: string;
    liveEtat: SondageQuestionLiveEtat;
    liveEtatLabel: string;
  } | null;
};

/**
 * Garde synchrone : rôle ADMIN. Le statut **actif** est relu en base
 * par {@link assertLivePilotReady} avant toute mutation.
 */
export function assertCanPilotLiveQuiz(actor: AuthContext | null): void {
  if (!actor || String(actor.role) !== "ADMIN") {
    throw new ServiceError("FORBIDDEN", "Non autorisé");
  }
  if (actor.status && String(actor.status) !== "Actif") {
    throw new ServiceError("FORBIDDEN", "Non autorisé");
  }
}

/**
 * Relit le compte en base : ADMIN **Actif** requis (session obsolète refusée).
 */
export async function assertLivePilotReady(
  actor: AuthContext | null
): Promise<void> {
  assertCanPilotLiveQuiz(actor);
  const user = await db.user.findUnique({
    where: { id: actor!.userId },
    select: { role: true, status: true },
  });
  if (
    !user ||
    String(user.role) !== "ADMIN" ||
    String(user.status) !== "Actif"
  ) {
    throw new ServiceError("FORBIDDEN", "Non autorisé");
  }
}

/**
 * Snapshot pilote : question active + liste des états.
 *
 * Aligné sur le panneau Web (`SondageLivePilotPanel`) :
 * - `questionFocusId` = question Ouverte, sinon dernière Fermee/CorrigeRevele ;
 * - **jamais** une question encore EnAttente (sinon le bouton « Ouvrir » disparaît) ;
 * - `nextQuestionId` = première EnAttente (cible de `open_next`).
 */
export function buildLivePilotSnapshot(questions: LiveQuestionRow[]) {
  const ouverte = questions.find((q) => q.liveEtat === "Ouverte") ?? null;
  const focus =
    ouverte ??
    [...questions].reverse().find(
      (q) => q.liveEtat === "Fermee" || q.liveEtat === "CorrigeRevele"
    ) ??
    null;
  const nextEnAttente =
    questions.find((q) => q.liveEtat === "EnAttente") ?? null;

  return {
    questionActiveId: ouverte?.id ?? null,
    questionFocusId: focus?.id ?? null,
    nextQuestionId: nextEnAttente?.id ?? null,
    questions: questions.map((q) => ({
      id: q.id,
      ordre: q.ordre,
      libelle: q.libelle,
      liveEtat: q.liveEtat,
      liveEtatLabel: sondageQuestionLiveEtatLabel(q.liveEtat),
      ouverte: isQuestionLiveOuverte(q.liveEtat),
    })),
  };
}

function toQuizDto(sondage: LiveQuizLoaded): LivePilotQuizDto {
  return {
    id: sondage.id,
    sujet: sondage.sujet,
    status: sondage.status,
    statutEffectif: getSondageStatutEffectif(sondage),
    modeEnDirect: sondage.modeEnDirect,
    modifiable: isSondageModifiable(sondage),
    snapshot: buildLivePilotSnapshot(sondage.questions),
  };
}

/**
 * Libellé d'état pour le résumé d'un quiz terminé.
 * Les questions jamais ouvertes affichent « Non diffusée ».
 */
export function liveEtatLabelForTerminatedQuiz(
  liveEtat: SondageQuestionLiveEtat | string
): string {
  if (liveEtat === "EnAttente") return "Non diffusée";
  return sondageQuestionLiveEtatLabel(liveEtat as SondageQuestionLiveEtat);
}

function commandResult(
  applied: boolean,
  message: string,
  sondage: LiveQuizLoaded
): LivePilotCommandResult {
  return { applied, message, quiz: toQuizDto(sondage) };
}

/**
 * Message de succès « ouvrir suivante » — numéro = position 1-based WEB-01
 * sur l’ensemble des questions (pas `ordre + 1`).
 *
 * @param questions - Toutes les questions du quiz (référence complète)
 * @param openedQuestionId - Question qui vient d’être ouverte
 */
export function formatOpenNextLiveQuestionSuccessMessage(
  questions: ReadonlyArray<{ id: string; ordre: number }>,
  openedQuestionId: string
): string {
  const position = livePilotQuestionPosition(
    sortLivePilotQuestionsByOrdre(questions),
    openedQuestionId
  );
  if (position == null) {
    return "Question ouverte aux réponses";
  }
  return `Question ${position} ouverte aux réponses`;
}

async function loadLiveQuizRows(
  client: Prisma.TransactionClient | typeof db,
  sondageId: string
): Promise<LiveQuizLoaded> {
  const sondage = await client.sondage.findUnique({
    where: { id: sondageId },
    select: {
      id: true,
      sujet: true,
      status: true,
      kind: true,
      modeEnDirect: true,
      dateDebut: true,
      dateFin: true,
      questions: {
        orderBy: { ordre: "asc" },
        select: {
          id: true,
          ordre: true,
          libelle: true,
          liveEtat: true,
        },
      },
    },
  });
  if (!sondage) throw new ServiceError("NOT_FOUND", "Quiz introuvable");
  if (sondage.kind !== SondageKind.Quiz) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      "Le mode En direct est réservé aux quiz"
    );
  }
  if (!sondage.modeEnDirect) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      "Ce quiz n’est pas en mode En direct"
    );
  }
  return {
    id: sondage.id,
    sujet: sondage.sujet,
    status: sondage.status,
    kind: sondage.kind,
    modeEnDirect: sondage.modeEnDirect,
    dateDebut: sondage.dateDebut,
    dateFin: sondage.dateFin,
    questions: sondage.questions,
  };
}

/**
 * Charge un quiz En direct (hors transaction).
 */
async function loadLiveQuizOrThrow(sondageId: string) {
  return loadLiveQuizRows(db, sondageId);
}

type LivePilotLockBarrier = "question" | "questions";

/**
 * Verrouille la ligne sondage (FOR UPDATE) puis exécute la mutation.
 * Barrières de test optionnelles après acquisition du verrou.
 */
async function withLivePilotLock<T>(
  sondageId: string,
  fn: (tx: Prisma.TransactionClient, sondage: LiveQuizLoaded) => Promise<T>,
  opts: LivePilotOpts = {},
  barrier: LivePilotLockBarrier = "question"
): Promise<T> {
  const hasBarrier =
    (barrier === "questions" && !!opts.afterQuestionsLocked) ||
    (barrier === "question" && !!opts.afterQuestionLocked);
  return db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM sondages WHERE id = ${sondageId} FOR UPDATE
    `;
      if (locked.length === 0) {
        throw new ServiceError("NOT_FOUND", "Quiz introuvable");
      }
      if (barrier === "questions" && opts.afterQuestionsLocked) {
        await opts.afterQuestionsLocked();
      }
      if (barrier === "question" && opts.afterQuestionLocked) {
        await opts.afterQuestionLocked();
      }
      const sondage = await loadLiveQuizRows(tx, sondageId);
      return fn(tx, sondage);
    },
    hasBarrier
      ? { maxWait: 15_000, timeout: 30_000 }
      : undefined
  );
}

/**
 * Liste par défaut : quiz En direct actuellement ouverts et pilotables
 * (status Ouvert + fenêtre de dates active). Les clôturés ne sont pas
 * proposés ici ; le détail reste accessible par id direct.
 */
export async function listLiveQuizzesForPilot(
  actor: AuthContext
): Promise<LivePilotListItemDto[]> {
  await assertLivePilotReady(actor);

  const now = new Date();
  const rows = await db.sondage.findMany({
    where: {
      kind: SondageKind.Quiz,
      modeEnDirect: true,
      status: SondageStatus.Ouvert,
      dateDebut: { lte: now },
      dateFin: { gte: now },
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      sujet: true,
      status: true,
      dateDebut: true,
      dateFin: true,
      questions: {
        orderBy: { ordre: "asc" },
        select: {
          id: true,
          ordre: true,
          libelle: true,
          liveEtat: true,
        },
      },
    },
  });

  return rows
    .filter((row) => isSondageModifiable(row, now))
    .map((row) => {
      const snap = buildLivePilotSnapshot(row.questions);
      // Aperçu liste : focus en cours, sinon prochaine à ouvrir (EnAttente).
      const focus =
        row.questions.find((q) => q.id === snap.questionFocusId) ??
        row.questions.find((q) => q.id === snap.nextQuestionId) ??
        null;
      const statutEffectif = getSondageStatutEffectif(row, now);
      return {
        id: row.id,
        sujet: row.sujet,
        status: row.status,
        statutEffectif,
        pilotable: true,
        questionCount: row.questions.length,
        focus: focus
          ? {
              ordre: focus.ordre,
              libelle: focus.libelle,
              liveEtat: focus.liveEtat,
              liveEtatLabel: sondageQuestionLiveEtatLabel(focus.liveEtat),
            }
          : null,
      };
    });
}

/**
 * Détail pilote d'un quiz En direct.
 */
export async function getLivePilotQuiz(
  actor: AuthContext,
  sondageId: string
): Promise<LivePilotQuizDto> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId });
  const sondage = await loadLiveQuizOrThrow(parsed.sondageId);
  return toQuizDto(sondage);
}

/**
 * Ouvre une question aux réponses (une seule à la fois).
 */
export async function openLiveQuestion(
  actor: AuthContext | null,
  sondageId: string,
  questionId: string,
  opts: LivePilotOpts = {}
): Promise<LivePilotCommandResult> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId, questionId });

  return withLivePilotLock(parsed.sondageId, async (tx, sondage) => {
    if (sondage.status !== SondageStatus.Ouvert) {
      throw new ServiceError(
        "FORBIDDEN",
        "Le quiz doit être ouvert pour piloter les questions"
      );
    }
    if (!isSondageModifiable(sondage)) {
      throw new ServiceError("FORBIDDEN", "Ce quiz est clôturé");
    }

    const target = sondage.questions.find((q) => q.id === parsed.questionId);
    if (!target) {
      throw new ServiceError("NOT_FOUND", "Question introuvable");
    }
    if (target.liveEtat === "Ouverte") {
      return commandResult(
        false,
        "Cette question est déjà ouverte (état actualisé).",
        sondage
      );
    }
    if (target.liveEtat === "CorrigeRevele" || target.liveEtat === "Fermee") {
      return commandResult(
        false,
        "Un autre animateur a déjà diffusé cette question ; ouvrez la suivante.",
        sondage
      );
    }

    const autreOuverte = sondage.questions.find(
      (q) => q.liveEtat === "Ouverte" && q.id !== parsed.questionId
    );
    if (autreOuverte) {
      return commandResult(
        false,
        "Un autre animateur a une question ouverte ; fermez-la d’abord.",
        sondage
      );
    }

    await tx.sondageQuestion.update({
      where: { id: parsed.questionId! },
      data: { liveEtat: SondageQuestionLiveEtat.Ouverte },
    });
    const refreshed = await loadLiveQuizRows(tx, parsed.sondageId);
    return commandResult(true, "Question ouverte aux réponses", refreshed);
  }, opts, "questions");
}

/**
 * Ferme les réponses de la question ouverte (sans révéler le corrigé).
 */
export async function closeLiveQuestion(
  actor: AuthContext | null,
  sondageId: string,
  questionId: string,
  opts: LivePilotOpts = {}
): Promise<LivePilotCommandResult> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId, questionId });

  return withLivePilotLock(parsed.sondageId, async (tx, sondage) => {
    if (!isSondageModifiable(sondage)) {
      throw new ServiceError("FORBIDDEN", "Ce quiz est clôturé");
    }
    const target = sondage.questions.find((q) => q.id === parsed.questionId);
    if (!target) throw new ServiceError("NOT_FOUND", "Question introuvable");

    if (target.liveEtat === "Fermee" || target.liveEtat === "CorrigeRevele") {
      return commandResult(
        false,
        target.liveEtat === "CorrigeRevele"
          ? "Un autre animateur a déjà révélé le corrigé ; écran actualisé."
          : "Un autre animateur a déjà fermé les réponses ; écran actualisé.",
        sondage
      );
    }
    if (target.liveEtat !== "Ouverte") {
      throw new ServiceError(
        "VALIDATION_ERROR",
        "Seule une question ouverte peut être fermée"
      );
    }

    await tx.sondageQuestion.update({
      where: { id: parsed.questionId! },
      data: { liveEtat: SondageQuestionLiveEtat.Fermee },
    });
    const refreshed = await loadLiveQuizRows(tx, parsed.sondageId);
    return commandResult(true, "Réponses fermées", refreshed);
  }, opts, "question");
}

/**
 * Révèle le corrigé d'une question fermée (ou déjà révélée = no-op).
 */
export async function revealLiveQuestionCorrige(
  actor: AuthContext | null,
  sondageId: string,
  questionId: string,
  opts: LivePilotOpts = {}
): Promise<LivePilotCommandResult> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId, questionId });

  return withLivePilotLock(parsed.sondageId, async (tx, sondage) => {
    if (!isSondageModifiable(sondage)) {
      throw new ServiceError("FORBIDDEN", "Ce quiz est clôturé");
    }
    const target = sondage.questions.find((q) => q.id === parsed.questionId);
    if (!target) throw new ServiceError("NOT_FOUND", "Question introuvable");
    if (target.liveEtat === "CorrigeRevele") {
      return commandResult(
        false,
        "Le corrigé est déjà révélé (état actualisé).",
        sondage
      );
    }
    if (target.liveEtat !== "Fermee") {
      throw new ServiceError(
        "VALIDATION_ERROR",
        "Fermez d’abord les réponses avant de révéler le corrigé"
      );
    }

    await tx.sondageQuestion.update({
      where: { id: parsed.questionId! },
      data: { liveEtat: SondageQuestionLiveEtat.CorrigeRevele },
    });
    const refreshed = await loadLiveQuizRows(tx, parsed.sondageId);
    return commandResult(true, "Corrigé révélé", refreshed);
  }, opts, "question");
}

/**
 * Passe à la question suivante : n’ouvre pas si une question est encore ouverte.
 * N’exige pas la révélation du corrigé (question peut rester Fermee).
 */
export async function openNextLiveQuestion(
  actor: AuthContext | null,
  sondageId: string,
  opts: LivePilotOpts = {}
): Promise<LivePilotCommandResult> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId });

  return withLivePilotLock(parsed.sondageId, async (tx, sondage) => {
    if (!isSondageModifiable(sondage)) {
      throw new ServiceError("FORBIDDEN", "Ce quiz est clôturé");
    }

    const ouverte = sondage.questions.find((q) => q.liveEtat === "Ouverte");
    if (ouverte) {
      return commandResult(
        false,
        "Une question est encore ouverte ; fermez-la avant de passer à la suivante.",
        sondage
      );
    }

    const next = sondage.questions.find((q) => q.liveEtat === "EnAttente");
    if (!next) {
      return commandResult(
        false,
        "Aucune question suivante en attente ; diffusion terminée ou déjà avancée.",
        sondage
      );
    }

    await tx.sondageQuestion.update({
      where: { id: next.id },
      data: { liveEtat: SondageQuestionLiveEtat.Ouverte },
    });
    const refreshed = await loadLiveQuizRows(tx, parsed.sondageId);
    return commandResult(
      true,
      formatOpenNextLiveQuestionSuccessMessage(refreshed.questions, next.id),
      refreshed
    );
  }, opts, "questions");
}

/**
 * Clôture un quiz En direct (périmètre animation). Distinct de la fermeture
 * d'une question. Ne publie ni corrigé collectif ni résultats.
 */
export async function closeLiveQuiz(
  actor: AuthContext,
  sondageId: string,
  opts: LivePilotOpts = {}
): Promise<LivePilotCommandResult> {
  await assertLivePilotReady(actor);
  const parsed = IdSchema.parse({ sondageId });

  return withLivePilotLock(parsed.sondageId, async (tx, sondage) => {
    if (sondage.status === SondageStatus.Cloture) {
      return commandResult(
        false,
        "Ce quiz est déjà clôturé (état actualisé).",
        sondage
      );
    }

    await tx.sondage.update({
      where: { id: parsed.sondageId },
      data: {
        status: SondageStatus.Cloture,
        resultatsVisiblesAdherents: false,
        corrigeVisiblesAdherents: false,
      },
    });
    const refreshed = await loadLiveQuizRows(tx, parsed.sondageId);
    return commandResult(true, "Quiz clôturé", refreshed);
  }, opts, "question");
}

/**
 * Active le mode En direct sur un quiz (ADMIN via actions). Réinitialise les états live.
 */
export async function setQuizModeEnDirect(
  sondageId: string,
  enabled: boolean
) {
  const parsed = IdSchema.parse({ sondageId });
  const sondage = await db.sondage.findUnique({
    where: { id: parsed.sondageId },
    select: {
      id: true,
      kind: true,
      status: true,
      modeEnDirect: true,
      questions: { select: { id: true, liveEtat: true } },
    },
  });
  if (!sondage) throw new ServiceError("NOT_FOUND", "Quiz introuvable");
  if (sondage.kind !== SondageKind.Quiz) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      "Le mode En direct est réservé aux quiz"
    );
  }

  if (!enabled) {
    const hasStarted = sondage.questions.some((q) => q.liveEtat !== "EnAttente");
    if (hasStarted && sondage.status === SondageStatus.Ouvert) {
      throw new ServiceError(
        "VALIDATION_ERROR",
        "Impossible de désactiver le mode En direct après le début de la diffusion"
      );
    }
  }

  await db.$transaction(async (tx) => {
    await tx.sondage.update({
      where: { id: sondage.id },
      data: { modeEnDirect: enabled },
    });
    if (enabled) {
      await tx.sondageQuestion.updateMany({
        where: { sondageId: sondage.id },
        data: { liveEtat: SondageQuestionLiveEtat.EnAttente },
      });
    }
  });

  return { modeEnDirect: enabled };
}

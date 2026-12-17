import { adminParticipationEligibleAdherentWhere } from "@/lib/sondages-admin-eligible";
import {
  computeLiveQuestionStats,
  countDistinctRespondentsForQuestion,
} from "@/lib/sondages-live-question-stats";

type StatsPrisma = {
  adherent: { count: (args?: object) => Promise<number> };
  sondageReponseItem: { findMany: (args: object) => Promise<unknown[]> };
};

function adherentIdFromItemRow(row: unknown): string | null {
  if (!row || typeof row !== "object") return null;
  if (!("Reponse" in row)) return null;
  const reponse = (row as { Reponse: unknown }).Reponse;
  if (!reponse || typeof reponse !== "object") return null;
  if (!("adherentId" in reponse)) return null;
  const id = (reponse as { adherentId: unknown }).adherentId;
  return typeof id === "string" ? id : null;
}

/**
 * Compte éligibles + répondants distincts **éligibles** pour une question.
 */
export async function queryLiveQuestionEligibleStats(
  prisma: StatsPrisma,
  args: { sondageId: string; questionId: string }
) {
  const eligibleWhere = adminParticipationEligibleAdherentWhere();
  const [eligibleCount, items] = await Promise.all([
    prisma.adherent.count({ where: eligibleWhere }),
    prisma.sondageReponseItem.findMany({
      where: {
        questionId: args.questionId,
        Reponse: {
          sondageId: args.sondageId,
          Adherent: eligibleWhere,
        },
      },
      select: {
        Reponse: { select: { adherentId: true } },
      },
    }),
  ]);

  const reponses = countDistinctRespondentsForQuestion(
    items
      .map(adherentIdFromItemRow)
      .filter((id): id is string => Boolean(id))
      .map((adherentId) => ({ adherentId }))
  );
  return computeLiveQuestionStats(reponses, eligibleCount);
}

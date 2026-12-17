"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Loader2,
  Play,
  Square,
  Eye,
  SkipForward,
  Radio,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { toast } from "react-toastify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  closeSondageLiveQuestion,
  getSondageLiveQuestionResponseStats,
  openNextSondageLiveQuestion,
  revealSondageLiveQuestionCorrige,
  setSondageModeEnDirect,
} from "@/actions/sondages";
import { isLiveDiffusionTerminee } from "@/lib/sondages";
import {
  createAdminLiveStatsPollController,
  type LiveStatsPollState,
} from "@/lib/sondages-admin-live-stats-poll";
import {
  formatLivePilotOpenQuestionLabel,
  formatLivePilotQuestionProgress,
  livePilotQuestionPosition,
  livePilotQuestionPrefix,
  sortLivePilotQuestionsByOrdre,
} from "@/lib/sondages-live-pilot-display";

type LiveQuestion = {
  id: string;
  ordre: number;
  libelle: string;
  liveEtat?: string;
};

interface SondageLivePilotPanelProps {
  sondageId: string;
  modeEnDirect: boolean;
  status: string;
  questions: LiveQuestion[];
  onChanged: () => void;
  /** Relit l’état serveur (pilote / résumé) sans perdre le reste de la page. */
  onRefresh?: () => void | Promise<void>;
  /** Indicateur pendant l’actualisation manuelle. */
  refreshing?: boolean;
  /** Bouton clôture affiché à part (présentation). */
  onCloturerQuiz?: () => void;
}

/**
 * Bouton Actualiser contrasté pour l’en-tête du panneau pilote.
 */
function PilotRefreshButton({
  onRefresh,
  refreshing,
  variant = "onBlue",
}: {
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  variant?: "onBlue" | "onMuted";
}) {
  if (!onRefresh) return null;
  const busy = Boolean(refreshing);
  const onBlue = variant === "onBlue";
  return (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      onClick={() => void onRefresh()}
      className={
        onBlue
          ? "bg-white text-blue-800 hover:bg-blue-50 border border-white font-semibold shadow-sm disabled:opacity-60"
          : "bg-blue-700 text-white hover:bg-blue-800 border border-blue-800 font-semibold shadow-sm disabled:opacity-60"
      }
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
      )}
      Actualiser
    </Button>
  );
}

const ETAT_COLORS: Record<string, string> = {
  EnAttente: "bg-slate-200 text-slate-900 border-slate-400",
  Ouverte: "bg-green-200 text-green-950 border-green-600",
  Fermee: "bg-amber-200 text-amber-950 border-amber-600",
  CorrigeRevele: "bg-blue-200 text-blue-950 border-blue-600",
};

const ETAT_COLORS_TERMINE: Record<string, string> = {
  ...ETAT_COLORS,
  EnAttente: "bg-slate-300 text-slate-900 border-slate-500",
};

const ETAT_LABELS: Record<string, string> = {
  EnAttente: "Question en attente",
  Ouverte: "Question ouverte",
  Fermee: "Question fermée",
  CorrigeRevele: "Corrigé révélé",
};

/** Libellé d’état : « Non diffusée » seulement dans le résumé d’un quiz terminé. */
function liveEtatLabelForDisplay(
  etat: string,
  opts: { quizTermine: boolean }
): string {
  if (etat === "EnAttente" && opts.quizTermine) {
    return "Non diffusée";
  }
  return ETAT_LABELS[etat] ?? etat;
}

/**
 * Pilote ADMIN du quiz En direct — présentation prioritaire sous le titre.
 */
export function SondageLivePilotPanel({
  sondageId,
  modeEnDirect,
  status,
  questions,
  onChanged,
  onRefresh,
  refreshing = false,
  onCloturerQuiz,
}: SondageLivePilotPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [confirmCloseQuestion, setConfirmCloseQuestion] = useState(false);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [statsState, setStatsState] = useState<LiveStatsPollState>({
    snapshot: null,
    stale: false,
    loading: false,
    error: null,
  });
  const statsPollRef = useRef<ReturnType<
    typeof createAdminLiveStatsPollController
  > | null>(null);
  // Liste de référence complète (tri copie) — base unique des numéros affichés.
  const sorted = sortLivePilotQuestionsByOrdre(questions);
  const total = sorted.length;
  const ouverte = sorted.find((q) => q.liveEtat === "Ouverte");
  const nextPending = sorted.find(
    (q) => (q.liveEtat ?? "EnAttente") === "EnAttente"
  );
  const focus =
    ouverte ??
    [...sorted]
      .reverse()
      .find((q) => q.liveEtat === "Fermee" || q.liveEtat === "CorrigeRevele") ??
    null;
  const focusPosition = focus
    ? livePilotQuestionPosition(sorted, focus.id)
    : livePilotQuestionPosition(sorted, nextPending?.id);
  const nextPendingPosition = livePilotQuestionPosition(
    sorted,
    nextPending?.id
  );
  const progressLabel = formatLivePilotQuestionProgress(focusPosition, total);
  const openNextLabel = formatLivePilotOpenQuestionLabel(nextPendingPosition);
  const canPilot = status === "Ouvert";
  const quizTermine = status === "Cloture";
  // Diffusion terminée seulement quand chaque question a son corrigé révélé
  // (pas dès la Fermee de la dernière : le cycle Ouverte→Fermee→CorrigeRevele
  // doit rester possible jusqu'à la dernière question).
  const diffusionTerminee = isLiveDiffusionTerminee(sorted);

  const run = async (
    key: string,
    fn: () => Promise<{
      success: boolean;
      error?: string;
      message?: string;
      applied?: boolean;
    }>
  ): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(key);
    try {
      const res = await fn();
      if (!res.success) {
        toast.error(res.error || "Action impossible");
        onChanged();
        return false;
      }
      if (res.applied === false) {
        toast.info(res.message || "État actualisé (autre animateur)");
      } else {
        toast.success(res.message || "OK");
      }
      onChanged();
      return true;
    } catch {
      toast.error("Résultat incertain. Actualisez avant de réessayer.");
      onChanged();
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!ouverte?.id || quizTermine || diffusionTerminee) {
      statsPollRef.current?.stop();
      statsPollRef.current = null;
      setStatsState({
        snapshot: null,
        stale: false,
        loading: false,
        error: null,
      });
      return undefined;
    }
    const controller = createAdminLiveStatsPollController({
      fetchStats: async ({ sondageId: sid, questionId }) => {
        const res = await getSondageLiveQuestionResponseStats(sid, questionId);
        if (res.success && res.data) {
          return { ok: true, data: res.data };
        }
        return {
          ok: false,
          error: res.error || "Impossible d’actualiser le compteur",
        };
      },
      isDocumentVisible: () =>
        typeof document === "undefined" || document.visibilityState === "visible",
    });
    controller.subscribe(setStatsState);
    statsPollRef.current = controller;
    controller.start({ sondageId, questionId: ouverte.id });
    const onVis = () => {
      controller.onVisibilityChange(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      controller.stop();
      if (statsPollRef.current === controller) statsPollRef.current = null;
    };
  }, [sondageId, ouverte?.id, quizTermine, diffusionTerminee]);

  if (!modeEnDirect) {
    return (
      <Card className="border-blue-200 shadow-sm">
        <CardHeader className="bg-gradient-to-r from-blue-50 to-white py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Radio className="h-4 w-4 text-blue-700" />
              Mode En direct
              <Badge className="bg-slate-200 text-slate-800 border border-slate-400">
                Inactif
              </Badge>
            </CardTitle>
            <PilotRefreshButton
              onRefresh={onRefresh}
              refreshing={refreshing}
              variant="onMuted"
            />
          </div>
        </CardHeader>
        <CardContent className="pt-3 space-y-3">
          <p className="text-sm text-slate-700">
            Diffusez les questions une par une. Chronomètre et classement hors
            de cette version.
          </p>
          <Button
            type="button"
            className="bg-blue-600 text-white hover:bg-blue-700 font-semibold"
            disabled={busy !== null || !canPilot}
            onClick={() =>
              run("enable", () =>
                setSondageModeEnDirect({ id: sondageId, enabled: true })
              )
            }
          >
            {busy === "enable" ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : null}
            Activer le mode En direct
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (quizTermine || diffusionTerminee) {
    return (
      <Card className="border-slate-300 shadow-sm">
        <CardHeader className="bg-slate-100 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex flex-wrap items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-slate-700" />
              {quizTermine ? "Quiz clôturé" : "Diffusion terminée"}
              <Badge className="bg-emerald-700 text-white border border-emerald-900 font-semibold">
                En direct
              </Badge>
              <Badge className="bg-slate-800 text-white border-0">
                {quizTermine ? "Clôturé" : "Terminé"}
              </Badge>
            </CardTitle>
            <PilotRefreshButton
              onRefresh={onRefresh}
              refreshing={refreshing}
              variant="onMuted"
            />
          </div>
        </CardHeader>
        <CardContent className="pt-3 space-y-3">
          <p className="text-sm text-slate-700">
            Résumé des {total} question{total > 1 ? "s" : ""}
          </p>
          <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
            {sorted.map((q) => {
              const etat = q.liveEtat ?? "EnAttente";
              return (
                <li
                  key={q.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="text-sm text-slate-900 min-w-0">
                    <span className="font-semibold text-slate-600 mr-2">
                      {livePilotQuestionPrefix(
                        livePilotQuestionPosition(sorted, q.id)
                      ) ?? "—"}
                    </span>
                    {q.libelle}
                  </span>
                  <Badge
                    className={`${(quizTermine || diffusionTerminee
                      ? ETAT_COLORS_TERMINE
                      : ETAT_COLORS)[etat] ?? ETAT_COLORS.EnAttente} border shrink-0`}
                  >
                    {liveEtatLabelForDisplay(etat, {
                      quizTermine: quizTermine || diffusionTerminee,
                    })}
                  </Badge>
                </li>
              );
            })}
          </ul>
          {!quizTermine && canPilot && onCloturerQuiz ? (
            <div className="pt-2 border-t border-slate-200">
              <Button
                type="button"
                className="bg-red-600 text-white hover:bg-red-700 font-semibold shadow-sm"
                disabled={busy !== null}
                onClick={onCloturerQuiz}
              >
                Clôturer le quiz
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  const focusEtat = focus?.liveEtat ?? "EnAttente";
  const autres = sorted.filter((q) => q.id !== focus?.id);

  return (
    <Card className="border-blue-300 shadow-md">
      <CardHeader className="bg-gradient-to-r from-blue-600 to-blue-700 text-white py-3 px-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex flex-wrap items-center gap-2 text-white">
            <Radio className="h-4 w-4" />
            Pilote En direct
            <Badge className="bg-white text-blue-900 border-0 font-semibold">
              Actif
            </Badge>
          </CardTitle>
          <PilotRefreshButton
            onRefresh={async () => {
              statsPollRef.current?.refreshNow();
              await onRefresh?.();
            }}
            refreshing={refreshing}
            variant="onBlue"
          />
        </div>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        {/* Question active mise en évidence */}
        <div className="rounded-lg border-2 border-blue-400 bg-blue-50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-bold text-blue-950">
              {progressLabel ??
                (total > 0
                  ? `${total} question${total > 1 ? "s" : ""}`
                  : "Aucune question")}
            </p>
            {focus ? (
              <Badge
                className={`${ETAT_COLORS[focusEtat] ?? ETAT_COLORS.EnAttente} border text-sm px-2.5 py-1 font-semibold`}
              >
                {ETAT_LABELS[focusEtat] ?? focusEtat}
              </Badge>
            ) : (
              <Badge className={`${ETAT_COLORS.EnAttente} border text-sm px-2.5 py-1 font-semibold`}>
                En attente
              </Badge>
            )}
          </div>

          {focus ? (
            <p className="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
              {focus.libelle}
            </p>
          ) : (
            <p className="text-sm text-slate-700">
              Aucune question en cours — ouvrez la prochaine.
            </p>
          )}

          {focusEtat === "Ouverte" && focus ? (
            <div
              className="rounded-md border border-blue-300 bg-white px-3 py-2.5 space-y-2"
              aria-live="polite"
            >
              <p className="text-base font-semibold text-slate-900 tabular-nums">
                {statsState.snapshot
                  ? `${statsState.snapshot.reponses} réponse${statsState.snapshot.reponses > 1 ? "s" : ""} sur ${statsState.snapshot.eligibles} adhérent${statsState.snapshot.eligibles > 1 ? "s" : ""} éligible${statsState.snapshot.eligibles > 1 ? "s" : ""} — ${statsState.snapshot.percentLabel}`
                  : statsState.loading
                    ? "Calcul des réponses…"
                    : statsState.error
                      ? "Compteur indisponible"
                      : "—"}
              </p>
              {statsState.snapshot && statsState.snapshot.eligibles > 0 ? (
                <div
                  className="h-2 w-full rounded-full bg-slate-200 overflow-hidden"
                  role="progressbar"
                  aria-valuenow={statsState.snapshot.reponses}
                  aria-valuemin={0}
                  aria-valuemax={statsState.snapshot.eligibles}
                  aria-label="Progression des réponses"
                >
                  <div
                    className="h-full bg-blue-600 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, (statsState.snapshot.reponses / statsState.snapshot.eligibles) * 100)}%`,
                    }}
                  />
                </div>
              ) : null}
              <p className="text-xs text-slate-600">
                {statsState.stale
                  ? "Dernière valeur connue — actualisation indisponible. Réessai automatique."
                  : "Actualisation automatique toutes les quelques secondes. Utilisez Actualiser pour forcer une mise à jour."}
              </p>
            </div>
          ) : null}

          {/* Commandes : un seul fermer ; après fermeture → révéler + suivante */}
          <div className="flex flex-wrap gap-2 pt-1">
            {!focus && nextPending && canPilot ? (
              <Button
                type="button"
                className="bg-blue-700 text-white hover:bg-blue-800 font-semibold shadow-sm"
                disabled={busy !== null}
                onClick={() =>
                  run("open-next", () =>
                    openNextSondageLiveQuestion({ sondageId })
                  )
                }
              >
                {busy === "open-next" ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Play className="h-4 w-4 mr-2" />
                )}
                {openNextLabel ?? "Ouvrir la prochaine question"}
              </Button>
            ) : null}

            {focusEtat === "Ouverte" && focus ? (
              <Button
                type="button"
                className="bg-amber-300 text-amber-950 hover:bg-amber-400 border border-amber-600 font-semibold shadow-sm"
                disabled={busy !== null}
                onClick={() => setConfirmCloseQuestion(true)}
              >
                {busy === "close" ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Square className="h-4 w-4 mr-2 fill-current" />
                )}
                Fermer les réponses
              </Button>
            ) : null}

            {focusEtat === "Fermee" && focus ? (
              <>
                <Button
                  type="button"
                  className="bg-blue-700 text-white hover:bg-blue-800 font-semibold shadow-sm"
                  disabled={busy !== null}
                  onClick={() => setConfirmReveal(true)}
                >
                  {busy === "reveal" ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Eye className="h-4 w-4 mr-2" />
                  )}
                  Révéler le corrigé
                </Button>
                {nextPending && canPilot ? (
                  <Button
                    type="button"
                    className="bg-blue-600 text-white hover:bg-blue-700 font-semibold shadow-sm"
                    disabled={busy !== null}
                    onClick={() =>
                      run("next", () =>
                        openNextSondageLiveQuestion({ sondageId })
                      )
                    }
                  >
                    {busy === "next" ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <SkipForward className="h-4 w-4 mr-2" />
                    )}
                    Question suivante
                  </Button>
                ) : null}
              </>
            ) : null}

            {focusEtat === "CorrigeRevele" && nextPending && canPilot ? (
              <Button
                type="button"
                className="bg-blue-700 text-white hover:bg-blue-800 font-semibold shadow-sm"
                disabled={busy !== null}
                onClick={() =>
                  run("next-after-reveal", () =>
                    openNextSondageLiveQuestion({ sondageId })
                  )
                }
              >
                {busy === "next-after-reveal" ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <SkipForward className="h-4 w-4 mr-2" />
                )}
                Question suivante
              </Button>
            ) : null}
          </div>
        </div>

        {/* Liste compacte des autres questions */}
        {autres.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">
              Autres questions
            </p>
            <ul className="rounded-md border border-slate-200 bg-white divide-y divide-slate-100">
              {autres.map((q) => {
                const etat = q.liveEtat ?? "EnAttente";
                return (
                  <li
                    key={q.id}
                    className="flex flex-wrap items-center gap-2 px-3 py-1.5"
                  >
                    <span className="text-xs font-bold text-slate-500 w-8 shrink-0">
                      {livePilotQuestionPrefix(
                        livePilotQuestionPosition(sorted, q.id)
                      ) ?? "—"}
                    </span>
                    <span className="text-sm text-slate-800 flex-1 min-w-0 truncate">
                      {q.libelle}
                    </span>
                    <Badge
                      className={`${ETAT_COLORS[etat] ?? ETAT_COLORS.EnAttente} border text-[11px] shrink-0`}
                    >
                      {ETAT_LABELS[etat] ?? etat}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Clôturer à part */}
        {canPilot && onCloturerQuiz ? (
          <div className="pt-2 border-t border-slate-200">
            <Button
              type="button"
              className="bg-red-600 text-white hover:bg-red-700 font-semibold shadow-sm"
              disabled={busy !== null}
              onClick={onCloturerQuiz}
            >
              Clôturer le quiz
            </Button>
            <p className="text-xs text-slate-600 mt-1.5">
              Arrête définitivement les réponses. Distinct de la fermeture
              d&apos;une question.
            </p>
          </div>
        ) : null}
      </CardContent>

      <AlertDialog
        open={confirmCloseQuestion}
        onOpenChange={setConfirmCloseQuestion}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fermer les réponses ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les adhérents ne pourront plus enregistrer ni modifier leur
              réponse pour cette question. Vous pourrez ensuite révéler le
              corrigé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>Retour</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 hover:bg-amber-700"
              disabled={busy !== null || !focus}
              onClick={(e) => {
                e.preventDefault();
                if (!focus) return;
                void (async () => {
                  const ok = await run("close", () =>
                    closeSondageLiveQuestion({
                      sondageId,
                      questionId: focus.id,
                    })
                  );
                  if (ok) setConfirmCloseQuestion(false);
                })();
              }}
            >
              Fermer les réponses
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmReveal} onOpenChange={setConfirmReveal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Révéler le corrigé de la question ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les adhérents verront le corrigé et leur résultat pour cette
              question, selon les règles du Quiz en direct.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>Retour</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy !== null || !focus}
              onClick={(e) => {
                e.preventDefault();
                if (!focus) return;
                void (async () => {
                  const ok = await run("reveal", () =>
                    revealSondageLiveQuestionCorrige({
                      sondageId,
                      questionId: focus.id,
                    })
                  );
                  if (ok) setConfirmReveal(false);
                })();
              }}
            >
              Révéler le corrigé
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

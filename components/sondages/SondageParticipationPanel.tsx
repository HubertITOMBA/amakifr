"use client";

import { useId, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  FilterX,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  applyParticipationFilters,
  computeParticipationTotals,
  hasActiveParticipationFilters,
  participationEmptyMessage,
  type LiveParticipationFilter,
  type ParticipationFilter,
} from "@/lib/sondages-admin-participation";
import {
  sondageAdminStatBoxClass,
  sondageAdminStatLabelClass,
  sondageAdminStatValueClass,
} from "@/components/sondages/sondage-admin-ui";

export type SondageParticipationData = {
  totalActifs: number;
  totalReponses: number;
  participants: Array<{
    adherentId: string;
    nomComplet: string;
    email?: string | null;
    aRepondu: boolean;
    aReponduQuestionLive?: boolean;
    soumiseLe?: string | null;
    modifieLe?: string | null;
  }>;
};

interface SondageParticipationPanelProps {
  participation: SondageParticipationData;
  questionCount: number;
  isQuizEnDirect: boolean;
  /** Question actuellement ouverte en direct (pour libellés filtre). */
  liveQuestionOpen: boolean;
  /**
   * Ouvre la réponse d'un adhérent.
   * @param adherentId - Identifiant de l'adhérent
   * @param triggerEl - Élément déclencheur (restauration du focus à la fermeture)
   */
  onViewReponse: (adherentId: string, triggerEl?: HTMLElement | null) => void;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  updatedAtIso?: string | null;
}

/**
 * Mise en évidence d'un champ filtré (bordure + anneau + fond).
 * Distinct du focus clavier (`focus-visible:ring-blue-500/50` sur Input).
 * L'état filtré reste aussi lisible via la valeur affichée (texte / SelectValue).
 */
const ACTIVE_FIELD_CLASS =
  "border-blue-700 ring-2 ring-blue-600/40 bg-blue-50/40";

/**
 * Onglet Participation — recherche, filtres et liste (ADMIN).
 * Tableau sur écran moyen et large ; liste verticale dépliable sur écran étroit.
 */
export function SondageParticipationPanel({
  participation,
  questionCount,
  isQuizEnDirect,
  liveQuestionOpen,
  onViewReponse,
  onRefresh,
  refreshing = false,
  updatedAtIso = null,
}: SondageParticipationPanelProps) {
  const idPrefix = useId();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ParticipationFilter>("all");
  const [liveFilter, setLiveFilter] =
    useState<LiveParticipationFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const liveMode = isQuizEnDirect && liveQuestionOpen;

  // Totaux toujours calculés sur la liste complète : la recherche et les
  // filtres n'affectent jamais les indicateurs globaux.
  const totals = useMemo(
    () => computeParticipationTotals(participation.participants),
    [participation.participants]
  );
  const tauxLabel =
    totals.tauxParticipationPct === null
      ? "—"
      : `${totals.tauxParticipationPct} %`;

  const filtered = useMemo(
    () =>
      applyParticipationFilters({
        participants: participation.participants,
        search,
        statusFilter,
        liveFilter,
        liveMode,
      }),
    [participation.participants, search, statusFilter, liveFilter, liveMode]
  );

  const searchActive = search.trim().length > 0;
  const statusActive = statusFilter !== "all";
  const liveActive = liveFilter !== "all";
  const anyFilterActive = hasActiveParticipationFilters({
    search,
    statusFilter,
    liveFilter,
  });

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setLiveFilter("all");
  };

  const toggleExpanded = (adherentId: string) =>
    setExpandedId((prev) => (prev === adherentId ? null : adherentId));

  const emptyMessage = participationEmptyMessage({
    search,
    statusFilter,
    liveFilter,
    totalParticipants: participation.participants.length,
  });

  return (
    <div className="space-y-4 min-w-0">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={sondageAdminStatBoxClass}>
          <p className={sondageAdminStatLabelClass}>
            Adhérents actuellement éligibles
          </p>
          <p className={sondageAdminStatValueClass}>{totals.totalEligibles}</p>
        </div>
        <div className={sondageAdminStatBoxClass}>
          <p className={sondageAdminStatLabelClass}>
            {isQuizEnDirect ? "Ont répondu au Quiz" : "Réponses au questionnaire"}
          </p>
          <p className={sondageAdminStatValueClass}>
            {totals.totalRepondantsEligibles}
          </p>
        </div>
        <div className={sondageAdminStatBoxClass}>
          <p className={sondageAdminStatLabelClass}>Taux global</p>
          <p className={sondageAdminStatValueClass}>{tauxLabel}</p>
        </div>
        <div className={sondageAdminStatBoxClass}>
          <p className={sondageAdminStatLabelClass}>Questions</p>
          <p className={sondageAdminStatValueClass}>{questionCount}</p>
        </div>
      </div>
      <p className="text-xs text-slate-600">
        Indicateurs calculés sur les adhérents actuellement éligibles
        (comptes actifs) ; ils ne dépendent pas de la recherche ni des filtres.
        {totals.tauxParticipationPct === null
          ? " Le taux n’est pas calculable : aucun adhérent éligible."
          : ""}
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <label
            htmlFor="participation-search"
            className="mb-1.5 block text-sm font-semibold text-slate-800"
          >
            Rechercher un adhérent
          </label>
          <div className="relative">
            {/*
              Cause du chevauchement 3B-bis : Input applique `sm:px-3`, qui
              écrase un `pl-11` non préfixé dès le breakpoint sm (desktop).
              Correction locale conservée : `pl-12 sm:pl-12`.
            */}
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <Input
              id="participation-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nom, prénom ou courriel…"
              className={`pl-12 sm:pl-12 text-base min-h-11 border-slate-300 focus-visible:ring-blue-500/50 ${
                searchActive ? ACTIVE_FIELD_CLASS : ""
              }`}
            />
          </div>
        </div>
        <div className="w-full sm:w-64">
          <label
            id={`${idPrefix}-status-label`}
            className="mb-1.5 block text-sm font-semibold text-slate-800"
          >
            Participation au questionnaire
          </label>
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as ParticipationFilter)}
          >
            <SelectTrigger
              aria-labelledby={`${idPrefix}-status-label`}
              className={`min-h-11 text-base ${
                statusActive ? ACTIVE_FIELD_CLASS : ""
              }`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les participants</SelectItem>
              <SelectItem value="repondu">Ont répondu</SelectItem>
              <SelectItem value="non_repondu">N&apos;ont pas répondu</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {liveMode ? (
          <div className="w-full sm:w-72">
            <label
              id={`${idPrefix}-live-label`}
              className="mb-1.5 block text-sm font-semibold text-slate-800"
            >
              Question en cours
            </label>
            <Select
              value={liveFilter}
              onValueChange={(v) =>
                setLiveFilter(v as LiveParticipationFilter)
              }
            >
              <SelectTrigger
                aria-labelledby={`${idPrefix}-live-label`}
                className={`min-h-11 text-base ${
                  liveActive ? ACTIVE_FIELD_CLASS : ""
                }`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous (affichage)</SelectItem>
                <SelectItem value="question_repondu">
                  Ont répondu à cette question
                </SelectItem>
                <SelectItem value="question_non_repondu">
                  Pas encore répondu à cette question
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className={`min-h-11 min-w-[11.5rem] shrink-0 justify-center border-slate-300 text-slate-800 ${
            anyFilterActive ? "border-blue-700 ring-2 ring-blue-600/40" : ""
          }`}
          onClick={resetFilters}
          disabled={!anyFilterActive}
        >
          <FilterX className="h-4 w-4 mr-2" aria-hidden />
          Effacer les filtres
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700 font-medium">
          {filtered.length} résultat{filtered.length > 1 ? "s" : ""} affiché
          {filtered.length > 1 ? "s" : ""} sur{" "}
          {participation.participants.length} adhérent
          {participation.participants.length > 1 ? "s" : ""} éligible
          {participation.participants.length > 1 ? "s" : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {updatedAtIso ? (
            <p className="text-xs text-slate-600">
              Liste actualisée à{" "}
              {new Intl.DateTimeFormat("fr-FR", {
                timeZone: "Europe/Paris",
                timeStyle: "medium",
              }).format(new Date(updatedAtIso))}
            </p>
          ) : null}
          {onRefresh ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9 border-slate-300"
              disabled={refreshing}
              onClick={() => void onRefresh()}
            >
              {refreshing ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-1" />
              )}
              Actualiser la liste
            </Button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p
          className="text-base text-slate-800 rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-center"
          role="status"
        >
          {emptyMessage}
        </p>
      ) : (
        <>
          {/* Écrans moyens et larges : tableau */}
          <div className="hidden md:block rounded-md border border-slate-200 overflow-x-auto max-w-full shadow-sm">
            <table className="w-full text-base min-w-[640px]">
              <thead className="bg-slate-200">
                <tr>
                  <th className="text-left p-3 font-bold text-slate-900 min-w-[160px]">
                    Adhérent
                  </th>
                  <th className="text-left p-3 font-bold text-slate-900">
                    Courriel
                  </th>
                  <th className="text-center p-3 font-bold text-slate-900">
                    Questionnaire
                  </th>
                  {liveMode ? (
                    <th className="text-center p-3 font-bold text-slate-900">
                      Question en cours
                    </th>
                  ) : null}
                  <th className="text-center p-3 font-bold text-slate-900">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr
                    key={p.adherentId}
                    className="border-t border-slate-200 even:bg-slate-50/60"
                  >
                    <td className="p-3 font-medium text-slate-900">
                      {p.nomComplet}
                    </td>
                    <td className="p-3 text-slate-600 truncate max-w-[220px]">
                      {p.email || "—"}
                    </td>
                    <td className="p-3 text-center">
                      <ParticipationBadge aRepondu={p.aRepondu} />
                    </td>
                    {liveMode ? (
                      <td className="p-3 text-center">
                        <LiveBadge repondu={Boolean(p.aReponduQuestionLive)} />
                      </td>
                    ) : null}
                    <td className="p-3 text-center">
                      {p.aRepondu ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-9 min-w-9 border-blue-400 text-blue-900 hover:bg-blue-50"
                          aria-label={`Voir la réponse de ${p.nomComplet}`}
                          onClick={(e) =>
                            onViewReponse(p.adherentId, e.currentTarget)
                          }
                        >
                          <Eye className="h-4 w-4" aria-hidden />
                        </Button>
                      ) : (
                        <span className="text-sm text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Écrans étroits : liste verticale dépliable */}
          <ul
            className="md:hidden divide-y divide-slate-200 rounded-md border border-slate-200 bg-white shadow-sm"
            aria-label="Participation des adhérents"
          >
            {filtered.map((p) => {
              const expanded = expandedId === p.adherentId;
              const detailsId = `${idPrefix}-details-${p.adherentId}`;
              return (
                <li key={p.adherentId} className="p-3 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900 break-words">
                        {p.nomComplet}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <ParticipationBadge aRepondu={p.aRepondu} />
                        {liveMode ? (
                          <LiveBadge repondu={Boolean(p.aReponduQuestionLive)} />
                        ) : null}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-10 w-10 shrink-0 p-0 border-slate-300 text-slate-800"
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      aria-label={`${
                        expanded ? "Masquer" : "Afficher"
                      } les détails de ${p.nomComplet}`}
                      onClick={() => toggleExpanded(p.adherentId)}
                    >
                      {expanded ? (
                        <ChevronUp className="h-5 w-5" aria-hidden />
                      ) : (
                        <ChevronDown className="h-5 w-5" aria-hidden />
                      )}
                    </Button>
                  </div>
                  {expanded ? (
                    <div
                      id={detailsId}
                      className="mt-3 space-y-2 rounded-md bg-slate-50 border border-slate-200 p-3 text-sm text-slate-800"
                    >
                      <p>
                        <span className="font-semibold">Courriel : </span>
                        <span className="break-all">{p.email || "—"}</span>
                      </p>
                      <p>
                        <span className="font-semibold">Questionnaire : </span>
                        {p.aRepondu ? "A répondu" : "En attente"}
                      </p>
                      {liveMode ? (
                        <p>
                          <span className="font-semibold">
                            Question en cours :{" "}
                          </span>
                          {p.aReponduQuestionLive ? "Répondu" : "Pas encore"}
                        </p>
                      ) : null}
                      {p.aRepondu ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-10 w-full justify-center border-blue-400 text-blue-900 hover:bg-blue-50"
                          onClick={(e) =>
                            onViewReponse(p.adherentId, e.currentTarget)
                          }
                        >
                          <Eye className="h-4 w-4 mr-2" aria-hidden />
                          Voir la réponse
                          <span className="sr-only"> de {p.nomComplet}</span>
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * Badge « A répondu » / « En attente » (texte + couleur).
 */
function ParticipationBadge({ aRepondu }: { aRepondu: boolean }) {
  return (
    <Badge
      className={
        aRepondu
          ? "bg-green-200 text-green-950 border border-green-600"
          : "bg-amber-100 text-amber-950 border border-amber-500"
      }
    >
      {aRepondu ? "A répondu" : "En attente"}
    </Badge>
  );
}

/**
 * Badge de réponse à la question en cours (Quiz en direct).
 */
function LiveBadge({ repondu }: { repondu: boolean }) {
  return (
    <Badge
      className={
        repondu
          ? "bg-blue-200 text-blue-950 border border-blue-600"
          : "bg-slate-200 text-slate-900 border border-slate-400"
      }
    >
      {repondu ? "Répondu" : "Pas encore"}
    </Badge>
  );
}

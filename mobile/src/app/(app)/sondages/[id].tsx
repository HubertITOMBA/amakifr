import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import {
  getMySurvey,
  getMySurveyCollectiveResults,
  submitMySurveyAnswers,
} from "@/api/sondages";
import {
  classifySurveySubmitOutcome,
  formatSurveyPeriod,
  formatSurveyProgress,
  sondageErrorMessage,
} from "@/api/sondages-state";
import {
  createLoadingGate,
  decideCollectiveFailure,
  decideCollectiveSuccess,
  shouldCommitLoadError,
  shouldCommitSurveyDetail,
} from "@/api/sondages-detail-sync";
import { createLivePollController } from "@/api/sondages-live-poll-controller";
import {
  isLiveSnapshotRegression,
  shouldApplySurveyFetch,
  shouldClearCollectiveResults,
  shouldShowSyncDegraded,
} from "@/api/sondages-live-sync";
import {
  canSubmitLiveAnswer,
  canWriteLiveReconcile,
  classifyLiveSubmitAftermath,
  clearLiveSelectionMap,
  createLiveSubmitOpId,
  effectiveConfirmedOptionId,
  formatLiveQuestionProgress,
  isLiveSelectionDirty,
  liveStatusMessage,
  liveSubmitLabel,
  nextLiveScrollRequest,
  purgeUnconfirmedLiveSelection,
  resolveReconcileAfterDetail,
  shouldExecuteLiveScroll,
  shouldPurgeLocalLiveSelection,
  shouldReleaseSavingLock,
  shouldScrollToNewLiveQuestion,
  validateLiveSubmitBeforePost,
  type LiveReconcileState,
  type LiveSubmitOpContext,
} from "@/api/sondages-live-ux";
import {
  closedParticipationMessage,
  closedQuestionVerdictLabel,
  shouldShowStandaloneSansReponse,
  collectiveAccessState,
  surveyContentKindLabel,
} from "@/api/sondages-closed-ux";
import { formatCollectiveEffectifLabels } from "@/api/sondages-collective-display";
import {
  ApiClientError,
  type MySurveyAnswerItem,
  type MySurveyCollectiveResultsDto,
  type MySurveyDetailDto,
  type MySurveyQuestionDto,
} from "@/api/types";
import { Card } from "@/components/ui/card";
import { ErrorBanner } from "@/components/ui/error-banner";
import { LoadingState } from "@/components/ui/loading-state";
import { PrimaryButton } from "@/components/ui/primary-button";
import { SecondaryButton } from "@/components/ui/secondary-button";
import {
  AmakiColors,
  AmakiRadius,
  AmakiSpacing,
  AmakiTypography,
} from "@/constants/theme";

type ChoiceKind = "radio" | "checkbox";

/**
 * Ligne de choix alignée Web : radio (unique) ou checkbox (multiple).
 * Indicateur + texte (pas uniquement la couleur).
 * Live : pastilles « Enregistrée » / « Non enregistré » en plus du style.
 */
function ChoiceRow({
  label,
  selected,
  kind,
  disabled,
  onPress,
  statusHint,
}: {
  label: string;
  selected: boolean;
  kind: ChoiceKind;
  disabled?: boolean;
  onPress: () => void;
  /** Pastille textuelle (live) — ne repose pas uniquement sur la couleur. */
  statusHint?: "confirmed" | "pending" | null;
}) {
  const a11yLabel =
    statusHint === "confirmed"
      ? `${label}. Réponse enregistrée`
      : statusHint === "pending"
        ? `${label}. Choix non enregistré`
        : label;
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole={kind === "radio" ? "radio" : "checkbox"}
      accessibilityState={{ checked: selected, disabled: Boolean(disabled) }}
      accessibilityLabel={a11yLabel}
      style={[
        styles.choiceRow,
        selected && styles.choiceRowSelected,
        statusHint === "confirmed" && styles.choiceRowConfirmed,
        statusHint === "pending" && styles.choiceRowPending,
      ]}
      hitSlop={4}
    >
      <View
        style={[
          kind === "radio" ? styles.radioOuter : styles.checkOuter,
          selected && styles.controlSelected,
          statusHint === "confirmed" && styles.controlConfirmed,
          statusHint === "pending" && styles.controlPending,
        ]}
      >
        {selected ? (
          kind === "radio" ? (
            <View style={styles.radioInner} />
          ) : (
            <Text style={styles.checkMark}>✓</Text>
          )
        ) : null}
      </View>
      <View style={styles.choiceTextCol}>
        <Text style={styles.choiceLabel}>{label}</Text>
        {statusHint === "confirmed" ? (
          <Text style={styles.choiceHint}>Enregistrée</Text>
        ) : null}
        {statusHint === "pending" ? (
          <Text style={styles.choiceHintPending}>Non enregistré</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * Questions + choix en lecture seule (consultation après clôture sans réponse).
 */
function ReadOnlyQuestions({ questions }: { questions: MySurveyQuestionDto[] }) {
  return (
    <>
      {questions.map((q) => (
        <Card key={q.id} style={styles.qCard}>
          <Text style={styles.qTitle}>
            {q.libelle}
            {q.obligatoire ? " *" : ""}
          </Text>
          {q.type === "TexteLibre" ? (
            <Text style={styles.metaMuted}>Champ texte libre</Text>
          ) : null}
          {q.type === "ChoixUnique" || q.type === "ChoixMultiple"
            ? q.options.map((o) => (
                <ChoiceRow
                  key={o.id}
                  kind={q.type === "ChoixUnique" ? "radio" : "checkbox"}
                  label={o.libelle}
                  selected={false}
                  disabled
                  onPress={() => {}}
                />
              ))
            : null}
          {q.type === "Matrice"
            ? q.lignesMatrice.map((line) => (
                <View key={line.id} style={styles.matrixRow}>
                  <Text style={styles.matrixLabel}>{line.libelle}</Text>
                  {q.options.map((o) => (
                    <ChoiceRow
                      key={o.id}
                      kind="radio"
                      label={o.libelle}
                      selected={false}
                      disabled
                      onPress={() => {}}
                    />
                  ))}
                </View>
              ))
            : null}
        </Card>
      ))}
    </>
  );
}

/** Accents bleu / turquoise pour les barres (alignés synthèse admin Web). */
const BAR_BLUE = AmakiColors.primary;
const BAR_TEAL = "#14b8a6";

/**
 * Ligne de résultat collectif : libellé, effectif, %, barre proportionnelle.
 * 0 % → piste vide (pas de remplissage).
 */
function CollectiveChoiceBar({
  libelle,
  count,
  percent,
  toneIndex,
}: {
  libelle: string;
  count: number;
  percent: number;
  toneIndex: number;
}) {
  const safePercent = Number.isFinite(percent)
    ? Math.max(0, Math.min(100, percent))
    : 0;
  const fillColor = toneIndex % 2 === 0 ? BAR_BLUE : BAR_TEAL;

  return (
    <View
      style={styles.resultRow}
      accessibilityLabel={`${libelle}, ${count}, ${safePercent} pour cent`}
    >
      <View style={styles.resultRowHeader}>
        <Text style={styles.resultLabel}>{libelle}</Text>
        <Text style={styles.resultMeta}>
          {count} — {safePercent} %
        </Text>
      </View>
      <View style={styles.resultTrack}>
        {safePercent > 0 ? (
          <View
            style={[
              styles.resultFill,
              {
                width: `${safePercent}%`,
                backgroundColor: fillColor,
              },
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * Bloc résultats collectifs (uniquement si ADMIN a autorisé).
 * Présentation distincte de « Ma synthèse » (accent turquoise).
 */
function CollectiveResultsBlock({
  data,
}: {
  data: MySurveyCollectiveResultsDto;
}) {
  const effectif = formatCollectiveEffectifLabels(data);
  return (
    <View style={styles.collectiveBlock}>
      <View style={styles.collectiveHeader}>
        <Text style={styles.collectiveTitle}>Résultats collectifs</Text>
        <Text style={styles.collectiveSubtitle}>
          Agrégats publiés pour les adhérents
        </Text>
      </View>
      <View style={styles.participationSummary}>
        <Text style={styles.participationLabel}>Participation</Text>
        <Text style={styles.participationValue}>{effectif.reponsesLine}</Text>
        <Text style={styles.participationValue}>{effectif.effectifLine}</Text>
        <Text style={styles.participationRate}>{effectif.tauxLine}</Text>
      </View>
      {data.questions.map((q) => (
        <Card key={q.id} style={styles.collectiveCard}>
          <Text style={styles.qTitle}>{q.libelle}</Text>
          {q.choix?.map((c, idx) => (
            <CollectiveChoiceBar
              key={c.optionId}
              libelle={c.libelle}
              count={c.count}
              percent={c.percent}
              toneIndex={idx}
            />
          ))}
          {q.matrice?.map((line) => (
            <View key={line.ligneId} style={styles.matrixRow}>
              <Text style={styles.matrixLabel}>{line.libelle}</Text>
              {line.colonnes.map((c, idx) => (
                <CollectiveChoiceBar
                  key={c.optionId}
                  libelle={c.libelle}
                  count={c.count}
                  percent={c.percent}
                  toneIndex={idx}
                />
              ))}
            </View>
          ))}
          {typeof q.textesCount === "number" ? (
            <Text style={styles.metaMuted}>
              {q.textesCount} réponse(s) texte
            </Text>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

/**
 * En-tête de section « Ma synthèse » (réponses personnelles).
 */
function PersonalSyntheseHeader() {
  return (
    <View style={styles.personalHeader}>
      <Text style={styles.personalTitle}>Ma synthèse</Text>
      <Text style={styles.personalSubtitle}>Vos réponses — lecture seule</Text>
    </View>
  );
}

/**
 * Accès rapides post-clôture (ancres).
 */
function ClosedQuickAccess({
  collectivePublished,
  onPersonal,
  onCollective,
}: {
  collectivePublished: boolean;
  onPersonal: () => void;
  onCollective: () => void;
}) {
  const collective = collectiveAccessState(collectivePublished);
  return (
    <View style={styles.quickAccessRow}>
      <SecondaryButton
        label="Ma synthèse"
        onPress={onPersonal}
        style={styles.quickAccessBtn}
      />
      <View style={styles.quickAccessCol}>
        <SecondaryButton
          label={collective.label}
          onPress={onCollective}
          disabled={!collective.enabled}
          style={styles.quickAccessBtn}
        />
        {collective.hint ? (
          <Text style={styles.quickAccessHint}>{collective.hint}</Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Questionnaire mobile — types Web (choix, texte, matrice).
 */
export default function SondageDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, setDetail] = useState<MySurveyDetailDto | null>(null);
  const [collective, setCollective] =
    useState<MySurveyCollectiveResultsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRefreshAction, setShowRefreshAction] = useState(false);
  const [syncDegraded, setSyncDegraded] = useState(false);
  const [items, setItems] = useState<MySurveyAnswerItem[]>([]);
  const liveSelectedRef = useRef<Record<string, string>>({});
  const savingRef = useRef(false);
  const fetchGenerationRef = useRef(0);
  const pollFailRef = useRef(0);
  const detailRef = useRef<MySurveyDetailDto | null>(null);
  const screenAliveRef = useRef(true);
  const loadingGateRef = useRef(createLoadingGate());
  const pollControllerRef = useRef<ReturnType<
    typeof createLivePollController
  > | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const questionTitleYRef = useRef(0);
  const personalAnchorYRef = useRef(0);
  const collectiveAnchorYRef = useRef(0);
  const lastScrolledQuestionIdRef = useRef<string | null>(null);
  const scrollTokenRef = useRef(0);
  const liveReconcileRef = useRef<LiveReconcileState>({ kind: "idle" });
  const savingOpIdRef = useRef<string | null>(null);
  /** Epoch UI live : Quiz / question / démontage — pas les GET poll. */
  const liveUiEpochRef = useRef(0);
  const [, setLiveTick] = useState(0);
  const [liveReconcile, setLiveReconcile] = useState<LiveReconcileState>({
    kind: "idle",
  });

  const setLiveReconcileState = useCallback((next: LiveReconcileState) => {
    liveReconcileRef.current = next;
    setLiveReconcile(next);
  }, []);

  const trySetLiveReconcile = useCallback(
    (next: LiveReconcileState, aftermath: "apply_full" | "apply_same_question_closed" | "discard_ui") => {
      if (!canWriteLiveReconcile(next, liveReconcileRef.current, aftermath)) {
        return false;
      }
      setLiveReconcileState(next);
      return true;
    },
    [setLiveReconcileState]
  );

  useEffect(() => {
    screenAliveRef.current = true;
    return () => {
      screenAliveRef.current = false;
    };
  }, []);

  // Changement de Quiz (param id) : reset sélection / reconcile / scroll.
  useEffect(() => {
    liveSelectedRef.current = {};
    lastScrolledQuestionIdRef.current = null;
    scrollTokenRef.current += 1;
    liveUiEpochRef.current += 1;
    setLiveReconcileState({ kind: "idle" });
    setLiveTick((n) => n + 1);
  }, [id, setLiveReconcileState]);

  // Scroll : déclenché par changement d’id question (pas seulement onLayout).
  useEffect(() => {
    const qid = detail?.live?.question?.id ?? null;
    const surveyId = detail?.id ?? id;
    if (!qid || !surveyId) return;
    if (
      !shouldScrollToNewLiveQuestion(lastScrolledQuestionIdRef.current, qid)
    ) {
      return;
    }
    const { token, request } = nextLiveScrollRequest({
      prevToken: scrollTokenRef.current,
      surveyId,
      questionId: qid,
    });
    scrollTokenRef.current = token;
    lastScrolledQuestionIdRef.current = qid;
    const run = () => {
      if (
        !shouldExecuteLiveScroll({
          request,
          latestToken: scrollTokenRef.current,
          screenAlive: screenAliveRef.current,
          currentSurveyId: detailRef.current?.id ?? id,
          currentQuestionId: detailRef.current?.live?.question?.id ?? null,
        })
      ) {
        return;
      }
      const y = Math.max(0, questionTitleYRef.current - 8);
      scrollRef.current?.scrollTo({ y, animated: true });
      void AccessibilityInfo.announceForAccessibility("Nouvelle question");
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(run);
    });
  }, [detail?.live?.question?.id, detail?.id, id]);

  const applyDetail = useCallback(
    async (
      data: MySurveyDetailDto,
      opts?: { syncAnswers?: boolean; generation?: number }
    ) => {
      const generation = opts?.generation ?? fetchGenerationRef.current;
      if (
        !shouldCommitSurveyDetail({
          responseGeneration: generation,
          currentGeneration: fetchGenerationRef.current,
          responseSurveyId: data.id,
          expectedSurveyId: id ?? data.id,
          screenAlive: screenAliveRef.current,
        })
      ) {
        return;
      }

      const prev = detailRef.current;
      if (prev?.modeEnDirect && data.modeEnDirect) {
        const prevLive = prev.live?.question
          ? [
              {
                id: prev.live.question.id,
                liveEtat: prev.live.question.liveEtat,
              },
            ]
          : [];
        const nextLive = data.live?.question
          ? [
              {
                id: data.live.question.id,
                liveEtat: data.live.question.liveEtat,
              },
            ]
          : [];
        if (isLiveSnapshotRegression(prevLive, nextLive)) {
          return;
        }
      }

      const prevQid = prev?.live?.question?.id ?? null;
      const liveQ = data.live?.question ?? null;
      const phase = data.live?.phase ?? null;

      // Clôture / disparition du live : vider les sélections locales.
      if (prev?.live && !data.live) {
        const cleared = clearLiveSelectionMap(liveSelectedRef.current);
        if (cleared.changed) {
          liveSelectedRef.current = cleared.next;
          setLiveTick((n) => n + 1);
        }
      }

      // Changement de question : purger l’ancienne sélection non confirmée.
      if (prevQid && liveQ && prevQid !== liveQ.id) {
        liveUiEpochRef.current += 1;
        const purgedPrev = purgeUnconfirmedLiveSelection(
          liveSelectedRef.current,
          prevQid,
          prev?.live?.question?.monOptionId ?? null
        );
        if (purgedPrev.changed) {
          liveSelectedRef.current = purgedPrev.next;
          setLiveTick((n) => n + 1);
        }
      } else if (prevQid && !liveQ) {
        liveUiEpochRef.current += 1;
      }

      detailRef.current = data;
      setDetail(data);
      pollControllerRef.current?.setDetailHint({
        modeEnDirect: Boolean(data.modeEnDirect),
        modifiable: Boolean(data.modifiable),
      });

      // Purge choix locaux non confirmés (poll / load / foreground sync).
      if (liveQ && shouldPurgeLocalLiveSelection(phase)) {
        const purged = purgeUnconfirmedLiveSelection(
          liveSelectedRef.current,
          liveQ.id,
          liveQ.monOptionId
        );
        if (purged.changed) {
          liveSelectedRef.current = purged.next;
          setLiveTick((n) => n + 1);
        }
      }

      const nextReconcile = resolveReconcileAfterDetail({
        reconcile: liveReconcileRef.current,
        questionId: liveQ?.id ?? null,
        monOptionId: liveQ?.monOptionId ?? null,
        phase,
      });
      if (
        JSON.stringify(nextReconcile) !==
        JSON.stringify(liveReconcileRef.current)
      ) {
        setLiveReconcileState(nextReconcile);
      }

      if (opts?.syncAnswers !== false) {
        setItems(data.maReponse?.items ?? []);
      }
      if (shouldClearCollectiveResults(data)) {
        setCollective(null);
      } else if (data.resultatsCollectifsPublies) {
        const surveyId = data.id;
        try {
          const results = await getMySurveyCollectiveResults(surveyId);
          const decision = decideCollectiveSuccess({
            responseGeneration: generation,
            currentGeneration: fetchGenerationRef.current,
            responseSurveyId: surveyId,
            currentSurveyId: detailRef.current?.id,
            currentResultatsPublies:
              detailRef.current?.resultatsCollectifsPublies,
            results,
            screenAlive: screenAliveRef.current,
          });
          if (decision.action === "set") {
            setCollective(results);
          } else if (decision.action === "clear") {
            setCollective(null);
          }
        } catch {
          const decision = decideCollectiveFailure({
            responseGeneration: generation,
            currentGeneration: fetchGenerationRef.current,
            responseSurveyId: surveyId,
            currentSurveyId: detailRef.current?.id,
            currentResultatsPublies:
              detailRef.current?.resultatsCollectifsPublies,
            screenAlive: screenAliveRef.current,
          });
          if (decision.action === "clear") {
            setCollective(null);
          }
        }
      }
    },
    [id, setLiveReconcileState]
  );

  const load = useCallback(
    async (opts?: { throwOnError?: boolean; clearBanner?: boolean }) => {
      if (!id) return;
      const generation = ++fetchGenerationRef.current;
      loadingGateRef.current.begin();
      setLoading(true);
      if (opts?.clearBanner !== false) {
        setError(null);
        setShowRefreshAction(false);
      }
      try {
        const data = await getMySurvey(id);
        if (
          !shouldCommitSurveyDetail({
            responseGeneration: generation,
            currentGeneration: fetchGenerationRef.current,
            responseSurveyId: data.id,
            expectedSurveyId: id,
            screenAlive: screenAliveRef.current,
          })
        ) {
          return;
        }
        await applyDetail(data, { generation });
        if (!shouldApplySurveyFetch(generation, fetchGenerationRef.current)) {
          return;
        }
        pollFailRef.current = 0;
        setSyncDegraded(false);
        setError(null);
        setShowRefreshAction(false);
      } catch (e) {
        if (opts?.throwOnError) {
          throw e;
        }
        if (!shouldCommitLoadError(generation, fetchGenerationRef.current)) {
          return;
        }
        setError(
          e instanceof ApiClientError
            ? sondageErrorMessage(e)
            : "Impossible de charger le sondage"
        );
      } finally {
        if (loadingGateRef.current.end()) {
          setLoading(false);
        }
      }
    },
    [id, applyDetail]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Actualisation auto : rapide si ouvert, lente après clôture (publications).
  useFocusEffect(
    useCallback(() => {
      if (!id) return undefined;
      screenAliveRef.current = true;

      const controller = createLivePollController({
        isAppActive: () => AppState.currentState === "active",
        onTick: async () => {
          const generation = ++fetchGenerationRef.current;
          try {
            const data = await getMySurvey(id);
            if (
              !shouldCommitSurveyDetail({
                responseGeneration: generation,
                currentGeneration: fetchGenerationRef.current,
                responseSurveyId: data.id,
                expectedSurveyId: id,
                screenAlive: screenAliveRef.current,
              })
            ) {
              return;
            }
            await applyDetail(data, {
              syncAnswers: !savingRef.current,
              generation,
            });
            if (!shouldApplySurveyFetch(generation, fetchGenerationRef.current)) {
              return;
            }
            pollFailRef.current = 0;
            setSyncDegraded(false);
          } catch {
            pollFailRef.current += 1;
            if (shouldShowSyncDegraded(pollFailRef.current)) {
              setSyncDegraded(true);
            }
          }
        },
      });

      pollControllerRef.current = controller;
      const current = detailRef.current;
      controller.setDetailHint(
        current
          ? {
              modeEnDirect: Boolean(current.modeEnDirect),
              modifiable: Boolean(current.modifiable),
            }
          : null
      );
      controller.start();

      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          controller.onAppActive();
        }
      });
      return () => {
        screenAliveRef.current = false;
        fetchGenerationRef.current += 1;
        controller.stop();
        if (pollControllerRef.current === controller) {
          pollControllerRef.current = null;
        }
        sub.remove();
      };
    }, [id, applyDetail])
  );

  const byQuestion = useMemo(() => {
    const map = new Map<string, MySurveyAnswerItem[]>();
    for (const item of items) {
      const list = map.get(item.questionId) ?? [];
      list.push(item);
      map.set(item.questionId, list);
    }
    return map;
  }, [items]);

  function setChoixUnique(questionId: string, optionId: string) {
    setItems((prev) => [
      ...prev.filter((i) => i.questionId !== questionId),
      { questionId, optionId },
    ]);
  }

  function toggleChoixMultiple(questionId: string, optionId: string) {
    setItems((prev) => {
      const others = prev.filter(
        (i) => !(i.questionId === questionId && i.optionId === optionId)
      );
      const exists = prev.some(
        (i) => i.questionId === questionId && i.optionId === optionId
      );
      if (exists) return others;
      return [...others, { questionId, optionId }];
    });
  }

  function setTexte(questionId: string, texteLibre: string) {
    setItems((prev) => [
      ...prev.filter((i) => i.questionId !== questionId),
      { questionId, texteLibre },
    ]);
  }

  function setMatrice(
    questionId: string,
    ligneMatriceId: string,
    optionId: string
  ) {
    setItems((prev) => [
      ...prev.filter(
        (i) =>
          !(i.questionId === questionId && i.ligneMatriceId === ligneMatriceId)
      ),
      { questionId, ligneMatriceId, optionId },
    ]);
  }

  async function save(mode: "partial" | "complete") {
    if (!id || !detail) return;
    if (!detail.modifiable) {
      Alert.alert("Sondage clôturé", "Ce sondage est maintenant clôturé.");
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setShowRefreshAction(false);
    try {
      const res = await submitMySurveyAnswers(id, { items, mode });
      if (mode === "complete" || res.estComplet) {
        Alert.alert("Enregistré", "Merci pour vos réponses.", [
          { text: "OK", onPress: () => router.back() },
        ]);
      } else {
        Alert.alert(
          "Brouillon enregistré",
          "Vous pourrez terminer plus tard."
        );
        try {
          await load({ throwOnError: true, clearBanner: false });
        } catch (reloadErr) {
          setShowRefreshAction(true);
          setError(
            reloadErr instanceof ApiClientError
              ? sondageErrorMessage(reloadErr, "reload_after_submit")
              : "Réponse enregistrée, mais l'écran n'a pas pu être actualisé. Utilisez Actualiser pour vérifier."
          );
        }
      }
    } catch (e) {
      if (e instanceof ApiClientError) {
        const outcome = classifySurveySubmitOutcome(e);
        setShowRefreshAction(outcome === "uncertain");
        setError(sondageErrorMessage(e, "submit"));
      } else {
        setShowRefreshAction(true);
        setError(
          "Résultat d'enregistrement incertain. Actualisez pour vérifier votre réponse avant de réessayer."
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (loading && !detail) return <LoadingState />;
  if (!detail) {
    return (
      <View style={styles.root}>
        <ErrorBanner message={error || "Sondage introuvable"} />
      </View>
    );
  }

  const vue = detail.vue ?? (detail.modifiable ? "formulaire" : "synthese");
  const synthese = detail.synthesePersonnelle;
  const live = detail.live;

  // Quiz En direct : une question à la fois (jamais le formulaire multi-questions).
  if (vue === "en_direct" || (detail.modeEnDirect && detail.modifiable)) {
    const q = live?.question ?? null;
    const ouverte = live?.phase === "question_ouverte";
    const confirmedEffective = effectiveConfirmedOptionId({
      monOptionId: q?.monOptionId ?? null,
      reconcile: liveReconcile,
      questionId: q?.id ?? null,
    });
    const selectedId =
      liveSelectedRef.current[q?.id ?? ""] ?? confirmedEffective ?? null;
    const dirty = isLiveSelectionDirty(selectedId, confirmedEffective);
    const progressLabel = q
      ? formatLiveQuestionProgress({
          ordre: q.ordre,
          questionPosition: live?.questionPosition,
          questionsTotal: live?.questionsTotal,
        })
      : null;
    const statusMsg = liveStatusMessage({
      phase: live?.phase,
      serverMessage: live?.message,
      monOptionId: confirmedEffective,
      dirty,
      reconcile: liveReconcile,
      diffusionTerminee: live?.diffusionTerminee,
      syncDegraded: false,
    });
    const submitEnabled = canSubmitLiveAnswer({
      ouverte,
      saving,
      selectedId,
      monOptionId: confirmedEffective,
      reconcile: liveReconcile,
    });
    const choicesDisabled =
      !ouverte || saving || liveReconcile.kind !== "idle";

    const onQuestionCardLayout = (e: LayoutChangeEvent) => {
      questionTitleYRef.current = e.nativeEvent.layout.y;
    };

    return (
      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {error ? <ErrorBanner message={error} /> : null}
        {syncDegraded ? (
          <ErrorBanner message="Synchronisation temporairement indisponible. Réessai automatique en cours." />
        ) : null}
        {showRefreshAction || liveReconcile.kind !== "idle" ? (
          <SecondaryButton
            label={loading ? "Actualisation…" : "Actualiser"}
            onPress={() => void load()}
            disabled={loading || saving}
            style={styles.btn}
          />
        ) : null}
        <Text style={styles.title}>{detail.sujet}</Text>
        <View style={styles.liveBadgeRow}>
          <Text style={styles.kindBadge}>
            {detail.kindLabel ?? detail.kind ?? "Quiz"}
          </Text>
          <Text style={styles.liveBadge}>En direct</Text>
        </View>
        <Text style={styles.period}>
          {formatSurveyPeriod(detail.dateDebut, detail.dateFin)}
        </Text>
        <Text style={styles.liveMessage} accessibilityLiveRegion="polite">
          {statusMsg}
        </Text>

        {!q ? (
          <Card style={styles.qCard}>
            <Text style={styles.waitingTitle}>
              En attente de la prochaine question
            </Text>
            <Text style={styles.metaMuted}>
              L&apos;écran se met à jour automatiquement.
            </Text>
          </Card>
        ) : (
          <Card style={styles.qCard} onLayout={onQuestionCardLayout}>
            {progressLabel ? (
              <Text style={styles.qMeta}>{progressLabel}</Text>
            ) : null}
            <Text
              style={styles.qTitle}
              accessibilityRole="header"
            >
              {q.libelle}
            </Text>
            {q.options.map((o) => {
              const isSelected = selectedId === o.id;
              const isConfirmed = confirmedEffective === o.id;
              let statusHint: "confirmed" | "pending" | null = null;
              if (ouverte && isConfirmed && isSelected && !dirty) {
                statusHint = "confirmed";
              } else if (ouverte && isSelected && dirty) {
                statusHint = "pending";
              } else if (ouverte && isConfirmed && dirty) {
                statusHint = "confirmed";
              }
              return (
                <ChoiceRow
                  key={o.id}
                  kind="radio"
                  label={o.libelle}
                  selected={isSelected}
                  disabled={choicesDisabled}
                  statusHint={statusHint}
                  onPress={() => {
                    if (choicesDisabled) return;
                    liveSelectedRef.current[q.id] = o.id;
                    setLiveTick((n) => n + 1);
                  }}
                />
              );
            })}
            {ouverte ? (
              <PrimaryButton
                label={liveSubmitLabel(Boolean(confirmedEffective), saving)}
                disabled={!submitEnabled}
                onPress={async () => {
                  if (savingRef.current) return;
                  const d0 = detailRef.current;
                  const live0 = d0?.live;
                  const q0 = live0?.question;
                  const questionIdAtStart = q.id;
                  const optionCandidate =
                    liveSelectedRef.current[questionIdAtStart] ?? selectedId;
                  const pre = validateLiveSubmitBeforePost({
                    surveyId: id,
                    detailSurveyId: d0?.id,
                    phase: live0?.phase,
                    questionId: q0?.id,
                    expectedQuestionId: questionIdAtStart,
                    optionId: optionCandidate,
                    optionIds: (q0?.options ?? []).map((o) => o.id),
                    monOptionId: q0?.monOptionId ?? null,
                    reconcile: liveReconcileRef.current,
                    saving: savingRef.current,
                  });
                  if (!pre.ok) return;

                  const opId = createLiveSubmitOpId();
                  const ctx: LiveSubmitOpContext = {
                    opId,
                    surveyId: id,
                    questionId: questionIdAtStart,
                    optionId: pre.optionId,
                    screenGeneration: liveUiEpochRef.current,
                  };
                  savingOpIdRef.current = opId;
                  savingRef.current = true;
                  setSaving(true);
                  setError(null);
                  setShowRefreshAction(false);

                  const snapshotAftermath = (): ReturnType<
                    typeof classifyLiveSubmitAftermath
                  > =>
                    classifyLiveSubmitAftermath({
                      ctx,
                      screenAlive: screenAliveRef.current,
                      currentSurveyId: detailRef.current?.id,
                      currentQuestionId:
                        detailRef.current?.live?.question?.id ?? null,
                      currentPhase: detailRef.current?.live?.phase ?? null,
                      currentScreenGeneration: liveUiEpochRef.current,
                    });

                  try {
                    await submitMySurveyAnswers(id, {
                      items: [
                        {
                          questionId: questionIdAtStart,
                          optionId: pre.optionId,
                        },
                      ],
                      mode: "partial",
                    });

                    let aftermath = snapshotAftermath();
                    if (aftermath === "apply_full") {
                      trySetLiveReconcile(
                        {
                          kind: "awaiting_reload",
                          questionId: questionIdAtStart,
                          optionId: pre.optionId,
                          opId,
                        },
                        aftermath
                      );
                      try {
                        await load({ throwOnError: true, clearBanner: false });
                      } catch (reloadErr) {
                        aftermath = snapshotAftermath();
                        if (aftermath === "apply_full") {
                          trySetLiveReconcile(
                            {
                              kind: "reload_failed",
                              questionId: questionIdAtStart,
                              optionId: pre.optionId,
                              opId,
                            },
                            aftermath
                          );
                          setShowRefreshAction(true);
                          setError(
                            reloadErr instanceof ApiClientError
                              ? sondageErrorMessage(
                                  reloadErr,
                                  "reload_after_submit"
                                )
                              : "Réponse enregistrée, mais l'écran n'a pas pu être actualisé. Utilisez Actualiser pour vérifier."
                          );
                        }
                      }
                    } else if (aftermath === "apply_same_question_closed") {
                      const mon =
                        detailRef.current?.live?.question?.monOptionId ?? null;
                      const purged = purgeUnconfirmedLiveSelection(
                        liveSelectedRef.current,
                        questionIdAtStart,
                        mon
                      );
                      liveSelectedRef.current = purged.next;
                      trySetLiveReconcile({ kind: "idle" }, aftermath);
                      setLiveTick((n) => n + 1);
                    }
                    // discard_ui : aucune mutation UI / reconcile
                  } catch (e) {
                    const outcome =
                      e instanceof ApiClientError
                        ? classifySurveySubmitOutcome(e)
                        : "uncertain";
                    const aftermath = snapshotAftermath();
                    if (aftermath === "discard_ui") {
                      // Ne pas polluer une autre question / quiz
                    } else if (outcome === "business_rejected") {
                      const mon =
                        detailRef.current?.live?.question?.id ===
                        questionIdAtStart
                          ? detailRef.current?.live?.question?.monOptionId ??
                            null
                          : null;
                      const purged = purgeUnconfirmedLiveSelection(
                        liveSelectedRef.current,
                        questionIdAtStart,
                        mon
                      );
                      liveSelectedRef.current = purged.next;
                      trySetLiveReconcile({ kind: "idle" }, aftermath);
                      setLiveTick((n) => n + 1);
                      if (aftermath === "apply_full") {
                        void load({ clearBanner: false });
                      }
                      if (
                        aftermath === "apply_full" ||
                        aftermath === "apply_same_question_closed"
                      ) {
                        setError(
                          e instanceof ApiClientError
                            ? sondageErrorMessage(e, "submit")
                            : "Enregistrement refusé."
                        );
                      }
                    } else if (aftermath === "apply_full") {
                      trySetLiveReconcile(
                        {
                          kind: "uncertain",
                          questionId: questionIdAtStart,
                          optionId: pre.optionId,
                          opId,
                        },
                        aftermath
                      );
                      setShowRefreshAction(true);
                      setError(
                        e instanceof ApiClientError
                          ? sondageErrorMessage(e, "submit")
                          : "Résultat d'enregistrement incertain. Actualisez pour vérifier votre réponse avant de réessayer."
                      );
                    } else if (aftermath === "apply_same_question_closed") {
                      const mon =
                        detailRef.current?.live?.question?.monOptionId ?? null;
                      const purged = purgeUnconfirmedLiveSelection(
                        liveSelectedRef.current,
                        questionIdAtStart,
                        mon
                      );
                      liveSelectedRef.current = purged.next;
                      trySetLiveReconcile({ kind: "idle" }, aftermath);
                      setLiveTick((n) => n + 1);
                    }
                  } finally {
                    if (
                      shouldReleaseSavingLock({
                        opId,
                        activeSavingOpId: savingOpIdRef.current,
                      })
                    ) {
                      savingOpIdRef.current = null;
                      savingRef.current = false;
                      setSaving(false);
                    }
                  }
                }}
              />
            ) : null}
            {live?.phase === "corrige_question" ? (
              <View style={styles.corrigeBox}>
                {typeof q.estCorrecte === "boolean" ? (
                  <Text
                    style={q.estCorrecte ? styles.corrigeOk : styles.corrigeKo}
                  >
                    {q.estCorrecte ? "Bonne réponse" : "Réponse incorrecte"}
                  </Text>
                ) : q.monOptionId == null ? (
                  <Text style={styles.metaMuted}>Sans réponse</Text>
                ) : null}
                {q.bonneReponse ? (
                  <Text style={styles.corrigeBonne}>
                    Corrigé : {q.bonneReponse}
                  </Text>
                ) : null}
                {q.explication ? (
                  <Text style={styles.corrigeExpl}>{q.explication}</Text>
                ) : null}
              </View>
            ) : null}
            {live?.phase === "question_fermee" ? (
              <Text style={styles.metaMuted}>
                Réponses fermées — en attente de la suite
              </Text>
            ) : null}
          </Card>
        )}
        {/* Pas de detail.conclusion pendant la vue en_direct (4B). */}
      </ScrollView>
    );
  }

  // Après clôture : synthèse / absence — badges, participation, ancres, Actualiser.
  if ((vue === "non_repondu" || vue === "synthese") && synthese) {
    const kindLabel = surveyContentKindLabel(detail.kind, detail.kindLabel);
    const participationMsg = closedParticipationMessage({
      kind: detail.kind,
      kindLabel: detail.kindLabel,
      aRepondu: Boolean(synthese.aRepondu),
      questions: synthese.questions,
    });
    const scrollToY = (y: number) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    };

    return (
      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={styles.content}
      >
        {error ? <ErrorBanner message={error} /> : null}
        {syncDegraded ? (
          <ErrorBanner message="Synchronisation temporairement indisponible. Réessai automatique en cours." />
        ) : null}
        <SecondaryButton
          label={loading ? "Actualisation…" : "Actualiser"}
          onPress={() => void load()}
          disabled={loading || saving}
          style={styles.btn}
        />
        <Text style={styles.title}>{detail.sujet}</Text>
        <View style={styles.liveBadgeRow}>
          <Text style={styles.kindBadge}>{kindLabel}</Text>
          {detail.modeEnDirect ? (
            <Text style={styles.liveBadge}>En direct</Text>
          ) : null}
          <Text style={styles.closedBadge}>Terminé</Text>
        </View>
        <Text style={styles.period}>
          {formatSurveyPeriod(detail.dateDebut, detail.dateFin)}
        </Text>
        <Text style={styles.closed}>
          Ce {kindLabel} est maintenant clôturé.
        </Text>
        <Card style={styles.qCard}>
          <Text style={styles.nonRepondu}>{participationMsg}</Text>
        </Card>
        <ClosedQuickAccess
          collectivePublished={Boolean(detail.resultatsCollectifsPublies)}
          onPersonal={() => scrollToY(personalAnchorYRef.current)}
          onCollective={() => {
            if (!detail.resultatsCollectifsPublies) return;
            scrollToY(collectiveAnchorYRef.current);
          }}
        />
        {detail.introduction ? (
          <Text style={styles.intro}>{detail.introduction}</Text>
        ) : null}
        {detail.conclusion ? (
          <Text style={styles.intro}>{detail.conclusion}</Text>
        ) : null}
        <View
          style={styles.personalBlock}
          onLayout={(e) => {
            personalAnchorYRef.current = e.nativeEvent.layout.y;
          }}
        >
          <PersonalSyntheseHeader />
          {synthese.corrigePublie && synthese.score ? (
            <View style={styles.scoreBox}>
              <Text style={styles.scoreLabel}>Score</Text>
              <Text style={styles.scoreValue}>
                {synthese.score.correct} / {synthese.score.total}
              </Text>
            </View>
          ) : null}
          {synthese.questions.length === 0 ? (
            <ReadOnlyQuestions questions={detail.questions} />
          ) : (
            synthese.questions.map((q) => {
              const hasAnswer = q.reponses.length > 0;
              const corrigePublie = Boolean(synthese.corrigePublie);
              const verdict = corrigePublie
                ? closedQuestionVerdictLabel({
                    hasAnswer,
                    estCorrecte: q.estCorrecte,
                  })
                : null;
              return (
                <Card key={q.questionId} style={styles.personalCard}>
                  <Text style={styles.qTitle}>{q.libelle}</Text>
                  {shouldShowStandaloneSansReponse({
                    hasAnswer,
                    corrigePublie,
                  }) ? (
                    <Text style={styles.metaMuted}>Sans réponse</Text>
                  ) : hasAnswer ? (
                    q.reponses.map((r, idx) => (
                      <Text
                        key={`${q.questionId}-${idx}`}
                        style={styles.syntheseAnswer}
                      >
                        {r}
                      </Text>
                    ))
                  ) : null}
                  {corrigePublie ? (
                    <View style={styles.corrigeBox}>
                      {verdict ? (
                        <Text
                          style={
                            verdict === "Bonne réponse"
                              ? styles.corrigeOk
                              : verdict === "Réponse incorrecte"
                                ? styles.corrigeKo
                                : styles.metaMuted
                          }
                        >
                          {verdict}
                        </Text>
                      ) : null}
                      {q.bonneReponse ? (
                        <Text style={styles.corrigeBonne}>
                          Corrigé : {q.bonneReponse}
                        </Text>
                      ) : null}
                      {q.explication ? (
                        <Text style={styles.corrigeExpl}>{q.explication}</Text>
                      ) : null}
                    </View>
                  ) : null}
                </Card>
              );
            })
          )}
        </View>
        <View
          onLayout={(e) => {
            collectiveAnchorYRef.current = e.nativeEvent.layout.y;
          }}
        >
          {collective ? (
            <CollectiveResultsBlock data={collective} />
          ) : (
            <Card style={styles.qCard} muted>
              <Text style={styles.metaMuted}>
                {detail.resultatsCollectifsPublies
                  ? "Chargement des résultats collectifs…"
                  : "Résultats collectifs : pas encore publiés."}
              </Text>
            </Card>
          )}
        </View>
      </ScrollView>
    );
  }

  // Ouvert : formulaire (réponses préchargées pour modification)
  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {error ? <ErrorBanner message={error} /> : null}
      {showRefreshAction ? (
        <SecondaryButton
          label={loading ? "Actualisation…" : "Actualiser"}
          onPress={() => void load()}
          disabled={loading || saving}
          style={styles.btn}
        />
      ) : null}
      <Text style={styles.title}>{detail.sujet}</Text>
      <Text style={styles.kindBadge}>
        {detail.kindLabel ?? detail.kind ?? "Sondage"}
      </Text>
      <Text style={styles.period}>
        {formatSurveyPeriod(detail.dateDebut, detail.dateFin)}
      </Text>
      <Text style={styles.progress}>
        {formatSurveyProgress(detail.requiredAnswered, detail.requiredTotal)}
      </Text>
      {detail.introduction ? (
        <Text style={styles.intro}>{detail.introduction}</Text>
      ) : null}

      {detail.questions.map((q) => {
        const answers = byQuestion.get(q.id) ?? [];
        return (
          <Card key={q.id} style={styles.qCard}>
            <Text style={styles.qTitle}>
              {q.libelle}
              {q.obligatoire ? " *" : ""}
            </Text>
            {q.type === "TexteLibre" ? (
              <TextInput
                style={styles.input}
                multiline
                editable={detail.modifiable}
                value={answers[0]?.texteLibre ?? ""}
                onChangeText={(t) => setTexte(q.id, t)}
                placeholder="Votre réponse"
                placeholderTextColor={AmakiColors.textMuted}
              />
            ) : null}
            {q.type === "ChoixUnique"
              ? q.options.map((o) => (
                  <ChoiceRow
                    key={o.id}
                    kind="radio"
                    label={o.libelle}
                    selected={answers.some((a) => a.optionId === o.id)}
                    disabled={!detail.modifiable}
                    onPress={() => setChoixUnique(q.id, o.id)}
                  />
                ))
              : null}
            {q.type === "ChoixMultiple"
              ? q.options.map((o) => (
                  <ChoiceRow
                    key={o.id}
                    kind="checkbox"
                    label={o.libelle}
                    selected={answers.some((a) => a.optionId === o.id)}
                    disabled={!detail.modifiable}
                    onPress={() => toggleChoixMultiple(q.id, o.id)}
                  />
                ))
              : null}
            {q.type === "Matrice"
              ? q.lignesMatrice.map((line) => (
                  <View key={line.id} style={styles.matrixRow}>
                    <Text style={styles.matrixLabel}>{line.libelle}</Text>
                    {q.options.map((o) => (
                      <ChoiceRow
                        key={o.id}
                        kind="radio"
                        label={o.libelle}
                        selected={answers.some(
                          (a) =>
                            a.ligneMatriceId === line.id && a.optionId === o.id
                        )}
                        disabled={!detail.modifiable}
                        onPress={() => setMatrice(q.id, line.id, o.id)}
                      />
                    ))}
                  </View>
                ))
              : null}
          </Card>
        );
      })}

      {detail.modifiable ? (
        <View style={styles.actions}>
          <SecondaryButton
            label={saving ? "…" : "Enregistrer et continuer plus tard"}
            onPress={() => void save("partial")}
            disabled={saving}
            style={styles.btn}
          />
          <PrimaryButton
            label={saving ? "…" : "Finaliser"}
            onPress={() => void save("complete")}
            disabled={saving}
            style={styles.btn}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AmakiColors.background },
  content: {
    paddingHorizontal: AmakiSpacing.lg,
    paddingTop: AmakiSpacing.lg,
    paddingBottom: AmakiSpacing["2xl"],
  },
  title: {
    ...AmakiTypography.title,
    color: AmakiColors.text,
    marginBottom: AmakiSpacing.xs,
  },
  kindBadge: {
    ...AmakiTypography.caption,
    fontWeight: "700",
    color: AmakiColors.primaryStrong,
    marginBottom: AmakiSpacing.xs,
  },
  liveBadgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: AmakiSpacing.xs,
    marginBottom: AmakiSpacing.xs,
  },
  liveBadge: {
    ...AmakiTypography.caption,
    fontWeight: "700",
    color: "#0f766e",
  },
  liveMessage: {
    ...AmakiTypography.body,
    color: AmakiColors.textSecondary,
    marginBottom: AmakiSpacing.md,
  },
  waitingTitle: {
    ...AmakiTypography.heading,
    color: AmakiColors.text,
    marginBottom: AmakiSpacing.xs,
  },
  qMeta: {
    ...AmakiTypography.caption,
    color: AmakiColors.textMuted,
    marginBottom: AmakiSpacing.xs,
  },
  period: {
    ...AmakiTypography.caption,
    color: AmakiColors.textMuted,
  },
  scoreBox: {
    backgroundColor: "#f0fdfa",
    borderWidth: 1,
    borderColor: "#99f6e4",
    borderRadius: AmakiRadius.md,
    padding: AmakiSpacing.md,
    marginBottom: AmakiSpacing.md,
    alignItems: "center",
  },
  scoreLabel: {
    ...AmakiTypography.caption,
    color: "#0f766e",
    fontWeight: "700",
  },
  scoreValue: {
    ...AmakiTypography.title,
    color: "#0f766e",
  },
  corrigeBox: {
    marginTop: AmakiSpacing.sm,
    paddingTop: AmakiSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: AmakiColors.border,
    gap: AmakiSpacing.xs,
  },
  corrigeOk: {
    ...AmakiTypography.caption,
    color: AmakiColors.success,
    fontWeight: "700",
  },
  corrigeKo: {
    ...AmakiTypography.caption,
    color: AmakiColors.danger,
    fontWeight: "700",
  },
  corrigeBonne: {
    ...AmakiTypography.body,
    color: AmakiColors.text,
  },
  corrigeExpl: {
    ...AmakiTypography.caption,
    color: AmakiColors.textSecondary,
  },
  nonRepondu: {
    ...AmakiTypography.body,
    color: AmakiColors.textSecondary,
    textAlign: "center",
    paddingVertical: AmakiSpacing.md,
  },
  syntheseAnswer: {
    ...AmakiTypography.body,
    color: AmakiColors.text,
    marginTop: AmakiSpacing.xs,
  },
  metaMuted: {
    ...AmakiTypography.caption,
    color: AmakiColors.textMuted,
    marginTop: AmakiSpacing.xs,
  },
  progress: {
    ...AmakiTypography.caption,
    color: AmakiColors.primaryStrong,
    fontWeight: "600",
    marginVertical: AmakiSpacing.sm,
  },
  intro: {
    ...AmakiTypography.body,
    color: AmakiColors.textSecondary,
    marginBottom: AmakiSpacing.md,
  },
  closed: {
    ...AmakiTypography.caption,
    color: AmakiColors.danger,
    fontWeight: "700",
    marginBottom: AmakiSpacing.md,
  },
  qCard: { marginBottom: AmakiSpacing.md },
  qTitle: {
    ...AmakiTypography.heading,
    color: AmakiColors.text,
    marginBottom: AmakiSpacing.sm,
  },
  input: {
    borderWidth: 1,
    borderColor: AmakiColors.border,
    borderRadius: AmakiRadius.md,
    padding: AmakiSpacing.sm,
    minHeight: 80,
    textAlignVertical: "top",
    color: AmakiColors.text,
    backgroundColor: AmakiColors.surface,
  },
  choiceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AmakiSpacing.sm,
    paddingVertical: AmakiSpacing.sm,
    paddingHorizontal: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.xs,
    borderRadius: AmakiRadius.md,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    backgroundColor: AmakiColors.surface,
    minHeight: 48,
  },
  choiceRowSelected: {
    borderColor: AmakiColors.primaryBorder,
    backgroundColor: AmakiColors.primarySoft,
  },
  choiceRowConfirmed: {
    borderColor: AmakiColors.success,
    borderStyle: "solid",
  },
  choiceRowPending: {
    borderColor: AmakiColors.warning,
    borderStyle: "dashed",
  },
  choiceTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  choiceHint: {
    ...AmakiTypography.caption,
    color: AmakiColors.success,
    fontWeight: "700",
  },
  choiceHintPending: {
    ...AmakiTypography.caption,
    color: AmakiColors.warning,
    fontWeight: "700",
  },
  controlConfirmed: {
    borderColor: AmakiColors.success,
  },
  controlPending: {
    borderColor: AmakiColors.warning,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: AmakiColors.textMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  checkOuter: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: AmakiColors.textMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  controlSelected: {
    borderColor: AmakiColors.primary,
    backgroundColor: AmakiColors.surface,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: AmakiColors.primary,
  },
  checkMark: {
    color: AmakiColors.primary,
    fontSize: 14,
    fontWeight: "800",
    lineHeight: 16,
  },
  choiceLabel: {
    ...AmakiTypography.body,
    color: AmakiColors.text,
    flex: 1,
  },
  matrixRow: { marginBottom: AmakiSpacing.md },
  matrixLabel: {
    ...AmakiTypography.caption,
    fontWeight: "700",
    color: AmakiColors.text,
    marginBottom: AmakiSpacing.xs,
  },
  actions: { gap: AmakiSpacing.sm, marginTop: AmakiSpacing.md },
  btn: { alignSelf: "stretch" },
  personalBlock: {
    marginTop: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.md,
  },
  quickAccessRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.md,
  },
  quickAccessCol: {
    flexGrow: 1,
    minWidth: 140,
    gap: 4,
  },
  quickAccessBtn: {
    alignSelf: "stretch",
    minHeight: 48,
  },
  quickAccessHint: {
    ...AmakiTypography.caption,
    color: AmakiColors.textMuted,
  },
  closedBadge: {
    ...AmakiTypography.caption,
    fontWeight: "700",
    color: AmakiColors.textMuted,
    backgroundColor: AmakiColors.surfaceMuted,
    borderWidth: 1,
    borderColor: AmakiColors.border,
    paddingHorizontal: AmakiSpacing.sm,
    paddingVertical: 2,
    borderRadius: AmakiRadius.sm,
    overflow: "hidden",
  },
  personalHeader: {
    backgroundColor: AmakiColors.primarySoft,
    borderWidth: 1,
    borderColor: AmakiColors.primaryBorder,
    borderRadius: AmakiRadius.md,
    padding: AmakiSpacing.md,
    marginBottom: AmakiSpacing.md,
  },
  personalTitle: {
    ...AmakiTypography.heading,
    color: AmakiColors.primaryStrong,
    marginBottom: AmakiSpacing.xs,
  },
  personalSubtitle: {
    ...AmakiTypography.caption,
    color: AmakiColors.textSecondary,
  },
  personalCard: {
    marginBottom: AmakiSpacing.md,
    borderColor: AmakiColors.primaryBorder,
  },
  collectiveBlock: {
    marginTop: AmakiSpacing.lg,
    paddingTop: AmakiSpacing.md,
    borderTopWidth: 1,
    borderTopColor: AmakiColors.border,
  },
  collectiveHeader: {
    backgroundColor: "#f0fdfa",
    borderWidth: 1,
    borderColor: "#99f6e4",
    borderRadius: AmakiRadius.md,
    padding: AmakiSpacing.md,
    marginBottom: AmakiSpacing.md,
  },
  collectiveTitle: {
    ...AmakiTypography.heading,
    color: "#0f766e",
    marginBottom: AmakiSpacing.xs,
  },
  collectiveSubtitle: {
    ...AmakiTypography.caption,
    color: AmakiColors.textSecondary,
  },
  participationSummary: {
    backgroundColor: "#ecfeff",
    borderWidth: 1,
    borderColor: "#a5f3fc",
    borderRadius: AmakiRadius.md,
    padding: AmakiSpacing.md,
    marginBottom: AmakiSpacing.md,
  },
  participationLabel: {
    ...AmakiTypography.caption,
    fontWeight: "700",
    color: "#0e7490",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: AmakiSpacing.xs,
  },
  participationValue: {
    ...AmakiTypography.body,
    color: AmakiColors.text,
  },
  participationRate: {
    ...AmakiTypography.title,
    color: "#0f766e",
    marginTop: AmakiSpacing.xs,
  },
  collectiveCard: {
    marginBottom: AmakiSpacing.md,
    borderColor: "#99f6e4",
  },
  resultRow: {
    marginBottom: AmakiSpacing.sm,
  },
  resultRowHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: AmakiSpacing.sm,
    marginBottom: AmakiSpacing.xs,
  },
  resultLabel: {
    ...AmakiTypography.body,
    color: AmakiColors.text,
    flex: 1,
    flexShrink: 1,
  },
  resultMeta: {
    ...AmakiTypography.caption,
    color: AmakiColors.textSecondary,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  resultTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: AmakiColors.surfaceMuted,
    overflow: "hidden",
  },
  resultFill: {
    height: "100%",
    borderRadius: 5,
  },
});

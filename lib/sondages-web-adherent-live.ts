/**
 * Protection WEB-LIVE-01 — parcours Web adhérent vs Quiz en direct.
 *
 * Décision produit : participation live uniquement via l’app mobile ;
 * le Web adhérent n’expose ni formulaire classique ni données live.
 */

export const WEB_LIVE_QUIZ_TITLE = "Quiz en direct";

export const WEB_LIVE_SUBMIT_REFUSED =
  "Ce Quiz en direct n’accepte les réponses que depuis l’application mobile AMAKI.";

/**
 * Indique si le questionnaire est un Quiz en mode En direct.
 *
 * @param sondage - Au moins le flag modeEnDirect issu de la base
 */
export function isWebAdherentLiveQuizBlocked(sondage: {
  modeEnDirect?: boolean | null;
}): boolean {
  return Boolean(sondage.modeEnDirect);
}

/**
 * Message d’orientation Web adhérent (ouvert vs clôturé).
 *
 * @param closed - true si le quiz n’est plus modifiable / clôturé effectif
 */
export function webLiveQuizAdherentMessage(closed: boolean): string {
  if (closed) {
    return "La consultation de ce Quiz en direct se fait depuis l’application mobile AMAKI.";
  }
  return "Ce Quiz en direct est accessible depuis l’application mobile AMAKI.";
}

export type WebAdherentLiveQuizStub = {
  id: string;
  sujet: string;
  kind: "Quiz";
  kindLabel: string;
  modeEnDirect: true;
  dateDebut: string;
  dateFin: string;
  /** Toujours false — aucun formulaire Web classique. */
  modifiable: false;
  questions: [];
  introduction: null;
  conclusion: null;
  maReponse: null;
  synthesePersonnelle: null;
  corrigePublie: false;
  corrigeVisiblesAdherents: undefined;
  /** Marqueur explicite pour l’UI Web. */
  webLiveBlocked: true;
  webLiveTitle: string;
  webLiveMessage: string;
};

/**
 * Construit la charge utile minimale autorisée pour le Web adhérent
 * sur un Quiz en direct (métadonnées + message uniquement).
 *
 * @param input - Identité + dates + état clôturé
 */
export function buildWebAdherentLiveQuizStub(input: {
  id: string;
  sujet: string;
  dateDebut: Date;
  dateFin: Date;
  closed: boolean;
}): WebAdherentLiveQuizStub {
  return {
    id: input.id,
    sujet: input.sujet,
    kind: "Quiz",
    kindLabel: "Quiz",
    modeEnDirect: true,
    dateDebut: input.dateDebut.toISOString(),
    dateFin: input.dateFin.toISOString(),
    modifiable: false,
    questions: [],
    introduction: null,
    conclusion: null,
    maReponse: null,
    synthesePersonnelle: null,
    corrigePublie: false,
    corrigeVisiblesAdherents: undefined,
    webLiveBlocked: true,
    webLiveTitle: WEB_LIVE_QUIZ_TITLE,
    webLiveMessage: webLiveQuizAdherentMessage(input.closed),
  };
}

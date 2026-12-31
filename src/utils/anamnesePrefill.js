// ═══════════════════ Anamnese answers from the last Aufklärung ═══════════════════
//
// A returning patient does not tap through the whole Fragebogen again: the
// answers of their last signed Aufklärung are set in the new form, and they
// check them before signing. The Aufklärung itself (text, conversation,
// signatures) happens every time; only the questionnaire is pre-filled.
//
// Rules:
//   - one source: the latest Aufklärung of this patient that was signed, not
//     refused and is at most PREFILL_MAX_AGE_DAYS old. If the wording it was
//     signed with is not known, nothing is carried (no fallback to an older one);
//   - only questions on the list of stable ones are carried (isCarriedQuestion).
//     Everything else is asked again at every visit: pregnancy, breastfeeding,
//     medication, planned or recent procedures, current symptoms, earlier
//     treatments of the same kind (the answer changes with the last visit), and
//     every question a practice wrote itself;
//   - a question is carried only when the earlier form asked the very same
//     question (same id, wording, examples and follow-up), so answers never move
//     between different questionnaires or across a reworded question.

export const PREFILL_MAX_AGE_DAYS = 365;

// Conditions that rarely change between two visits. Ids of the built-in templates
// (v3 = Botulinum, f1 = Dermalfiller, th = therapeutic, q… = the older Botulinum form).
// Not on it on purpose: *_medikamente, *_immunsystem and *_autoimmun (ask about medication),
// *_gesicht_eingriffe, *_botox_vorher, *_filler_vorher, *_zahn_op, *_impfung, *_operation,
// *_haut, *_schlucken, *_atemnot, and the questions for women.
const STABLE_ID = new RegExp("^(?:(?:v3|f1|th)_(?:allergie|insekten|blutung|blutung_familie|infektion|herzkreislauf|thrombose|implantate|stoffwechsel|neuromuskulaer|lidschwaeche|augen|muskel_skelett|psyche|wundheilung|herpes|permanent|weitere|rauchen)"
  + "|q2_allergie|q3_blutungsneigung|q4_infektionskrankheit|q5_herzkreislauf|q6_nervensystem|q7_psychisch|q8_erbkrankheit|q9_wundheilung|q10_narbenwucherung|q11_lichtempfindlichkeit|q12_lippenherpes|q15_tabak)$");

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

/** May the answer come from the last Aufklärung? Only for a known stable question; anything unknown is asked again. */
export function isCarriedQuestion(question, template) {
  if (!question || question.subQuestion) return false;
  if ((template?.additionalQuestionsWomen || []).some((q) => q.id === question.id)) return false;
  return STABLE_ID.test(question.id || "");
}

/** Asked again at every visit */
export const isFreshQuestion = (question, template) => !isCarriedQuestion(question, template);

const sameQuestion = (a, b) => norm(a.label) === norm(b.label) && norm(a.details) === norm(b.details) && norm(a.followUp) === norm(b.followUp) && !a.subQuestion === !b.subQuestion;

const dayOf = (iso) => (typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : "");

/** Day the earlier Aufklärung was signed by the patient (YYYY-MM-DD), or "" */
export function consentSignedDay(doc) {
  const cd = doc?.consentData || {};
  if (cd.refused || !cd._signatures?.patient || !cd.answers) return "";
  return dayOf(cd.signedAt) || dayOf(doc?.invoiceMeta?.datum) || "";
}

const daysBetween = (fromDay, toDay) => Math.round((new Date(`${toDay}T12:00:00`) - new Date(`${fromDay}T12:00:00`)) / 86400000);

/**
 * Answers to set in a new form.
 * @param template          template of the new Aufklärung
 * @param previous          earlier Aufklärungen of the same patient (documents with consentData)
 * @param today             YYYY-MM-DD
 * @param templateOf        (consentData) => the template that Aufklärung was signed with, or null when its wording is not known
 * @returns null when nothing can be carried, else { answers, fromDay, fromId, questionIds }
 */
export function anamnesePrefill(template, previous, today, templateOf) {
  if (!template || !today) return null;
  const candidates = (previous || [])
    .map((doc) => ({ doc, day: consentSignedDay(doc) }))
    .filter(({ day }) => day && day <= today && daysBetween(day, today) <= PREFILL_MAX_AGE_DAYS)
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : String(b.doc.consentData.signedAt || "").localeCompare(String(a.doc.consentData.signedAt || ""))));
  const source = candidates[0];
  if (!source) return null;

  const old = source.doc.consentData;
  const oldTemplate = templateOf ? templateOf(old) : null;
  if (!oldTemplate) return null;
  const oldQuestions = new Map((oldTemplate.questions || []).map((q) => [q.id, q]));
  const answers = {};
  const questionIds = [];
  for (const q of template.questions || []) {
    if (!isCarriedQuestion(q, template)) continue;
    const before = oldQuestions.get(q.id);
    if (!before || !sameQuestion(before, q)) continue;
    const value = old.answers[q.id];
    if (value !== true && value !== false) continue;
    answers[q.id] = value;
    if (value === true && typeof old.answers[`${q.id}_text`] === "string") answers[`${q.id}_text`] = old.answers[`${q.id}_text`];
    questionIds.push(q.id);
  }
  if (questionIds.length === 0) return null;
  return { answers, fromDay: source.day, fromId: source.doc._supabaseId || source.doc.id || null, questionIds };
}

/** What the new Aufklärung records about it: where the answers came from and which were left as they were. */
export function prefillRecord(prefill, answers) {
  if (!prefill) return undefined;
  const same = (id) => answers?.[id] === prefill.answers[id]
    && (prefill.answers[id] !== true || (answers?.[`${id}_text`] || "") === (prefill.answers[`${id}_text`] || ""));
  return { fromDay: prefill.fromDay, fromId: prefill.fromId, questionIds: prefill.questionIds, unchangedIds: prefill.questionIds.filter(same) };
}

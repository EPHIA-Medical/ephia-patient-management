// ═══════════════════ Anamnese answers from the last Aufklärung ═══════════════════
//
// A returning patient does not tap through the whole Fragebogen again: the
// answers of their last signed Aufklärung are set in the new form, and they
// check them before signing. The Aufklärung itself (text, conversation,
// signatures) happens every time; only the questionnaire is pre-filled.
//
// Rules:
//   - one source: the latest Aufklärung of this patient that was signed, not
//     refused and is at most PREFILL_MAX_AGE_DAYS old;
//   - a question is carried only when the earlier form asked the very same
//     question (same id and same wording), so answers never move between
//     different questionnaires or across a reworded question;
//   - questions about what can change from one visit to the next are never
//     carried and have to be answered again (isFreshQuestion).

export const PREFILL_MAX_AGE_DAYS = 365;

// Current medication, planned or recent procedures and current symptoms
const FRESH_ID = /_(medikamente|zahn_op|impfung|operation|haut|schlucken|atemnot)$/;

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

/** Asked again at every visit: pregnancy and breastfeeding (the additional questions for women) and whatever FRESH_ID names. */
export function isFreshQuestion(question, template) {
  if (!question) return false;
  if ((template?.additionalQuestionsWomen || []).some((q) => q.id === question.id)) return true;
  return FRESH_ID.test(question.id || "");
}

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
 * @param templateOf        (consentData) => the template that Aufklärung was signed with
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
  const oldQuestions = new Map((oldTemplate?.questions || []).map((q) => [q.id, q]));
  const answers = {};
  const questionIds = [];
  for (const q of template.questions || []) {
    if (isFreshQuestion(q, template)) continue;
    const before = oldQuestions.get(q.id);
    if (!before || norm(before.label) !== norm(q.label)) continue;
    const value = old.answers[q.id];
    if (value !== true && value !== false) continue;
    answers[q.id] = value;
    if (value === true) {
      if (typeof old.answers[`${q.id}_text`] === "string") answers[`${q.id}_text`] = old.answers[`${q.id}_text`];
      // The follow-up of a subQuestion ("Gab es dabei Komplikationen?") is stored under fixed keys
      if (q.subQuestion && before.subQuestion) {
        const k = old.answers.q13_komplikationen;
        if (k === true || k === false) answers.q13_komplikationen = k;
        if (k === true && typeof old.answers.q13_komplikationen_text === "string") answers.q13_komplikationen_text = old.answers.q13_komplikationen_text;
      }
    }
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

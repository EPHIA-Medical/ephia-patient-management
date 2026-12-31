import { test } from "node:test";
import assert from "node:assert/strict";
import { anamnesePrefill, isFreshQuestion, consentSignedDay, prefillRecord, PREFILL_MAX_AGE_DAYS } from "../src/utils/anamnesePrefill.js";

const template = {
  id: "t1",
  questions: [
    { id: "x_medikamente", label: "Nehmen Sie Medikamente ein?", followUp: "Welche?" },
    { id: "x_allergie", label: "Haben Sie eine Allergie?", followUp: "Welche?" },
    { id: "x_herz", label: "Haben Sie eine Herz-Kreislauf-Erkrankung?" },
    { id: "x_botox_vorher", label: "Wurden Sie schon einmal behandelt?", subQuestion: true },
    { id: "x_zahn_op", label: "Ist eine Zahnbehandlung geplant?" },
  ],
  additionalQuestionsWomen: [{ id: "x_schwanger", label: "Könnten Sie schwanger sein?" }],
};
const templateOf = () => template;
const TODAY = "2026-12-31";
const consent = (day, answers, extra = {}) => ({
  id: `c_${day}`,
  invoiceMeta: { datum: day },
  consentData: { signedAt: `${day}T10:00:00.000Z`, _signatures: { patient: "sig" }, answers, ...extra },
});
const fullAnswers = {
  x_medikamente: true, x_medikamente_text: "Präparat A",
  x_allergie: true, x_allergie_text: "Latex",
  x_herz: false,
  x_botox_vorher: true, q13_komplikationen: true, q13_komplikationen_text: "Hämatom",
  x_zahn_op: false, x_schwanger: false,
};

test("questions about what changes between visits are always asked again", () => {
  assert.equal(isFreshQuestion(template.questions[0], template), true); // medication
  assert.equal(isFreshQuestion(template.questions[4], template), true); // planned procedure
  assert.equal(isFreshQuestion(template.additionalQuestionsWomen[0], template), true); // pregnancy
  assert.equal(isFreshQuestion(template.questions[1], template), false);
  for (const id of ["v3_medikamente", "f1_zahn_op", "f1_haut", "th_impfung", "th_operation", "th_schlucken", "th_atemnot"]) {
    assert.equal(isFreshQuestion({ id }, {}), true, id);
  }
  for (const id of ["v3_allergie", "v3_herzkreislauf", "f1_herpes", "th_weitere"]) assert.equal(isFreshQuestion({ id }, {}), false, id);
});

test("carries the last answers except the always-fresh ones", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
  assert.equal(p.fromDay, "2026-09-01");
  assert.deepEqual(p.questionIds, ["x_allergie", "x_herz", "x_botox_vorher"]);
  assert.deepEqual(p.answers, {
    x_allergie: true, x_allergie_text: "Latex",
    x_herz: false,
    x_botox_vorher: true, q13_komplikationen: true, q13_komplikationen_text: "Hämatom",
  });
  for (const k of ["x_medikamente", "x_medikamente_text", "x_zahn_op", "x_schwanger"]) assert.equal(k in p.answers, false, k);
});

test("takes the latest eligible Aufklärung, not a refused, unsigned or too old one", () => {
  const older = consent("2026-03-01", { ...fullAnswers, x_herz: true });
  const newer = consent("2026-10-01", fullAnswers);
  assert.equal(anamnesePrefill(template, [older, newer], TODAY, templateOf).fromDay, "2026-10-01");
  const refused = consent("2026-11-01", fullAnswers, { refused: true });
  const unsigned = consent("2026-11-15", fullAnswers, { _signatures: {} });
  assert.equal(anamnesePrefill(template, [older, newer, refused, unsigned], TODAY, templateOf).fromDay, "2026-10-01");
  assert.equal(consentSignedDay(refused), "");
  assert.equal(consentSignedDay(unsigned), "");
  const tooOld = consent("2025-12-30", fullAnswers);
  assert.equal(anamnesePrefill(template, [tooOld], TODAY, templateOf), null);
  assert.equal(PREFILL_MAX_AGE_DAYS, 365);
  assert.equal(anamnesePrefill(template, [consent("2025-12-31", fullAnswers)], TODAY, templateOf).fromDay, "2025-12-31");
  assert.equal(anamnesePrefill(template, [consent("2027-01-05", fullAnswers)], TODAY, templateOf), null);
});

test("a question is only carried when the earlier form asked the very same question", () => {
  const reworded = { ...template, questions: template.questions.map((q) => (q.id === "x_herz" ? { ...q, label: "Hatten Sie je eine Herzerkrankung?" } : q)) };
  const p = anamnesePrefill(reworded, [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
  assert.deepEqual(p.questionIds, ["x_allergie", "x_botox_vorher"]);
  const other = { id: "t2", questions: [{ id: "y_allergie", label: "Haben Sie eine Allergie?" }] };
  assert.equal(anamnesePrefill(other, [consent("2026-09-01", fullAnswers)], TODAY, templateOf), null);
});

test("unanswered questions stay empty and nothing at all gives no prefill", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", { x_herz: false, x_allergie: null })], TODAY, templateOf);
  assert.deepEqual(p.questionIds, ["x_herz"]);
  assert.equal(anamnesePrefill(template, [consent("2026-09-01", { x_medikamente: true })], TODAY, templateOf), null);
  assert.equal(anamnesePrefill(template, [], TODAY, templateOf), null);
  assert.equal(anamnesePrefill(template, null, TODAY, templateOf), null);
});

test("a 'Nein' does not drag an old follow-up text along", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", { x_allergie: false, x_allergie_text: "alt", x_botox_vorher: false, q13_komplikationen: true })], TODAY, templateOf);
  assert.deepEqual(p.answers, { x_allergie: false, x_botox_vorher: false });
});

test("the record names the source and which answers were left unchanged", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
  const now = { ...p.answers, x_herz: true, x_allergie_text: "Latex, Pflaster" };
  const rec = prefillRecord(p, now);
  assert.equal(rec.fromDay, "2026-09-01");
  assert.equal(rec.fromId, "c_2026-09-01");
  assert.deepEqual(rec.unchangedIds, ["x_botox_vorher"]);
  assert.equal(prefillRecord(null, now), undefined);
});

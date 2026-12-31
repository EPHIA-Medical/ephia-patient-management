import { test } from "node:test";
import assert from "node:assert/strict";
import { anamnesePrefill, isFreshQuestion, isCarriedQuestion, consentSignedDay, prefillRecord, PREFILL_MAX_AGE_DAYS } from "../src/utils/anamnesePrefill.js";

const template = {
  id: "t1",
  questions: [
    { id: "v3_medikamente", label: "Nehmen Sie Medikamente ein?", followUp: "Welche?" },
    { id: "v3_allergie", label: "Haben Sie eine Allergie?", details: "(z.B. Latex)", followUp: "Welche?" },
    { id: "v3_herzkreislauf", label: "Haben Sie eine Herz-Kreislauf-Erkrankung?" },
    { id: "v3_botox_vorher", label: "Wurden Sie schon einmal behandelt?", subQuestion: true },
    { id: "v3_gesicht_eingriffe", label: "Hatten Sie Eingriffe im Gesicht?" },
    { id: "eigene_frage", label: "Eine Frage der Praxis?" },
  ],
  additionalQuestionsWomen: [{ id: "v3_schwanger", label: "Könnten Sie schwanger sein?" }],
};
const templateOf = () => template;
const TODAY = "2026-12-31";
const consent = (day, answers, extra = {}) => ({
  id: `c_${day}`,
  invoiceMeta: { datum: day },
  consentData: { signedAt: `${day}T10:00:00.000Z`, _signatures: { patient: "sig" }, answers, ...extra },
});
const fullAnswers = {
  v3_medikamente: true, v3_medikamente_text: "Präparat A",
  v3_allergie: true, v3_allergie_text: "Latex",
  v3_herzkreislauf: false,
  v3_botox_vorher: true, q13_komplikationen: true, q13_komplikationen_text: "Hämatom",
  v3_gesicht_eingriffe: false, eigene_frage: false, v3_schwanger: false,
};

test("only known stable questions are carried; everything else is asked again", () => {
  const byId = (id) => template.questions.find((q) => q.id === id);
  assert.equal(isCarriedQuestion(byId("v3_allergie"), template), true);
  assert.equal(isCarriedQuestion(byId("v3_herzkreislauf"), template), true);
  for (const id of ["v3_medikamente", "v3_botox_vorher", "v3_gesicht_eingriffe", "eigene_frage"]) assert.equal(isCarriedQuestion(byId(id), template), false, id);
  assert.equal(isCarriedQuestion(template.additionalQuestionsWomen[0], template), false);
  for (const id of ["v3_immunsystem", "f1_autoimmun", "f1_zahn_op", "f1_haut", "f1_filler_vorher", "th_impfung", "th_operation", "th_schlucken", "th_atemnot", "th_botox_vorher", "q1_medikamente", "q13_botox_vorher", "q14_gesichts_op", "zf1_schwanger", "x_allergie", "allergie", ""]) {
    assert.equal(isCarriedQuestion({ id }, {}), false, id);
    assert.equal(isFreshQuestion({ id }, {}), true, id);
  }
  for (const id of ["f1_herpes", "th_weitere", "th_muskel_skelett", "f1_permanent", "q2_allergie", "q15_tabak"]) assert.equal(isCarriedQuestion({ id }, {}), true, id);
  // a stable id on a question with a sub-question is still asked again
  assert.equal(isCarriedQuestion({ id: "v3_allergie", subQuestion: true }, {}), false);
});

test("carries the last answers of the stable questions only", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
  assert.equal(p.fromDay, "2026-09-01");
  assert.deepEqual(p.questionIds, ["v3_allergie", "v3_herzkreislauf"]);
  assert.deepEqual(p.answers, { v3_allergie: true, v3_allergie_text: "Latex", v3_herzkreislauf: false });
});

test("takes the latest eligible Aufklärung, not a refused, unsigned or too old one", () => {
  const older = consent("2026-03-01", { ...fullAnswers, v3_herzkreislauf: true });
  const newer = consent("2026-10-01", fullAnswers);
  assert.equal(anamnesePrefill(template, [older, newer], TODAY, templateOf).fromDay, "2026-10-01");
  const refused = consent("2026-11-01", fullAnswers, { refused: true });
  const unsigned = consent("2026-11-15", fullAnswers, { _signatures: {} });
  assert.equal(anamnesePrefill(template, [older, newer, refused, unsigned], TODAY, templateOf).fromDay, "2026-10-01");
  assert.equal(consentSignedDay(refused), "");
  assert.equal(consentSignedDay(unsigned), "");
  assert.equal(anamnesePrefill(template, [consent("2025-12-30", fullAnswers)], TODAY, templateOf), null);
  assert.equal(PREFILL_MAX_AGE_DAYS, 365);
  assert.equal(anamnesePrefill(template, [consent("2025-12-31", fullAnswers)], TODAY, templateOf).fromDay, "2025-12-31");
  assert.equal(anamnesePrefill(template, [consent("2027-01-05", fullAnswers)], TODAY, templateOf), null);
});

test("nothing is carried when the wording of the latest Aufklärung is not known", () => {
  const older = consent("2026-03-01", fullAnswers, { known: true });
  const newer = consent("2026-10-01", fullAnswers);
  assert.equal(anamnesePrefill(template, [older, newer], TODAY, (cd) => (cd.known ? template : null)), null);
  assert.equal(anamnesePrefill(template, [newer], TODAY, null), null);
});

test("a question is only carried when the earlier form asked the very same question", () => {
  const change = (patch) => ({ ...template, questions: template.questions.map((q) => (q.id === "v3_allergie" ? { ...q, ...patch } : q)) });
  for (const patch of [{ label: "Haben Sie Allergien?" }, { details: "(z.B. Pflaster)" }, { followUp: "Wogegen?" }]) {
    const p = anamnesePrefill(change(patch), [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
    assert.deepEqual(p.questionIds, ["v3_herzkreislauf"], JSON.stringify(patch));
  }
  const other = { id: "t2", questions: [{ id: "f1_allergie", label: "Haben Sie eine Allergie?" }] };
  assert.equal(anamnesePrefill(other, [consent("2026-09-01", fullAnswers)], TODAY, templateOf), null);
});

test("unanswered questions stay empty and nothing at all gives no prefill", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", { v3_herzkreislauf: false, v3_allergie: null })], TODAY, templateOf);
  assert.deepEqual(p.questionIds, ["v3_herzkreislauf"]);
  assert.equal(anamnesePrefill(template, [consent("2026-09-01", { v3_medikamente: true })], TODAY, templateOf), null);
  assert.equal(anamnesePrefill(template, [], TODAY, templateOf), null);
  assert.equal(anamnesePrefill(template, null, TODAY, templateOf), null);
});

test("a 'Nein' does not drag an old follow-up text along", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", { v3_allergie: false, v3_allergie_text: "alt" })], TODAY, templateOf);
  assert.deepEqual(p.answers, { v3_allergie: false });
});

test("the record names the source and which answers were left unchanged", () => {
  const p = anamnesePrefill(template, [consent("2026-09-01", fullAnswers)], TODAY, templateOf);
  assert.deepEqual(prefillRecord(p, { ...p.answers }).unchangedIds, ["v3_allergie", "v3_herzkreislauf"]);
  const rec = prefillRecord(p, { ...p.answers, v3_herzkreislauf: true, v3_allergie_text: "Latex, Pflaster" });
  assert.equal(rec.fromDay, "2026-09-01");
  assert.equal(rec.fromId, "c_2026-09-01");
  assert.deepEqual(rec.unchangedIds, []);
  assert.equal(prefillRecord(null, {}), undefined);
});

test("the signed wording is only known from the snapshot or the exact built-in version", async () => {
  const { registerHooks } = await import("node:module");
  registerHooks(await import("./_resolve-hooks.mjs"));
  const { signedConsentTemplate } = await import("../src/components/consent/consentTemplateStore.js");
  const { CONSENT_TEMPLATES } = await import("../src/components/consent/consentTemplates.js");
  const builtin = CONSENT_TEMPLATES[0];
  assert.equal(signedConsentTemplate({ templateId: builtin.id, templateVersion: builtin.version }).id, builtin.id);
  assert.equal(signedConsentTemplate({ templateId: builtin.id, templateVersion: "0.1" }), null);
  assert.equal(signedConsentTemplate({ templateId: builtin.id }), null);
  assert.equal(signedConsentTemplate({ templateId: "unbekannt", templateVersion: "1.0" }), null);
  assert.equal(signedConsentTemplate({ templateSnapshot: { id: "eigen", sections: [], questions: [{ id: "a", label: "A?" }] } }).questions.length, 1);
  assert.equal(signedConsentTemplate(null), null);
});

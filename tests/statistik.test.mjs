import { register } from "node:module";
register("./_resolve-hooks.mjs", import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";

const { countedTreatments, countedInvoices, perMonth, perPraeparat, yearsOf } = await import("../src/utils/statistik.js");

const doku = (o, datum, praeparat = "Bocouture") => ({ _standalone: true, treatmentDoc: { behandlungsDatum: datum, praeparat }, ...o });
const rechnung = (o, datum, betrag = 100) => ({ _docType: "rechnung", praeparat: "Bocouture", invoiceMeta: { datum, behandlungsdatum: datum, nummer: "1" }, lineItems: [{ betrag }], ...o });
const today = "2026-12-21";

test("Behandlungsdoku and Rechnung of one Termin are one treatment", () => {
  const t = countedTreatments([
    doku({ _behandlungId: "b1", _patientId: "p1" }, "2026-03-02"),
    rechnung({ _behandlungId: "b1", _patientId: "p1" }, "2026-03-05"),
    rechnung({ _patientId: "p1" }, "2026-03-02"), // same day, not linked to the Termin
  ], today);
  assert.deepEqual(t, [{ datum: "2026-03-02", patient: "p1", praeparate: ["Bocouture"] }]);
});

test("same patient and day without a Termin is one treatment, other days and patients are not", () => {
  const t = countedTreatments([
    doku({ _patientId: "p1" }, "2026-03-02"), rechnung({ _patientId: "p1" }, "2026-03-02"),
    doku({ _patientId: "p1" }, "2026-04-02"), doku({ _patientId: "p2" }, "2026-03-02"),
  ], today);
  assert.equal(t.length, 3);
});

test("Aufklärung, Honorarvereinbarung, consultation and future dates do not count", () => {
  assert.deepEqual(countedTreatments([
    { _consentForm: true, _behandlungId: "b1", savedAt: "2026-01-01" },
    rechnung({ _hvOnly: true, _docType: "hv" }, "2026-01-01"),
    rechnung({ beratungOnly: true }, "2026-01-01"),
    doku({ _patientId: "p1" }, "2026-12-22"),
  ], today), []);
});

test("revenue counts Rechnungen only, with MwSt. unless exempt", () => {
  const r = countedInvoices([
    rechnung({ paymentStatus: "bezahlt" }, "2026-01-10"), rechnung({ _kleinunternehmer: true }, "2026-01-11"),
    doku({ invoiceMeta: { nummer: "1", datum: "2026-01-10" } }, "2026-01-10"), rechnung({ _hvOnly: true }, "2026-01-10"),
  ]);
  assert.deepEqual(r, [{ datum: "2026-01-10", betrag: 119, bezahlt: true }, { datum: "2026-01-11", betrag: 100, bezahlt: false }]);
  assert.equal(perMonth(r, "2026", (x) => x.betrag)[0], 219);
});

test("grouping by month, year and Präparat", () => {
  const t = [{ datum: "2025-12-31", praeparate: [] }, { datum: "2026-01-01", praeparate: ["Bocouture", "Relfydess"] }, { datum: "2026-01-09", praeparate: ["bocouture"] }];
  assert.equal(perMonth(t, "2026")[0], 2);
  assert.deepEqual(yearsOf(t), ["2026", "2025"]);
  assert.deepEqual(perPraeparat(t), [{ name: "Bocouture", count: 2 }, { name: "Ohne Angabe", count: 1 }, { name: "Relfydess", count: 1 }]);
});

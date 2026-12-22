import { register } from "node:module";
register("./_resolve-hooks.mjs", import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";

const { withHistory, photoIdsOf } = await import("../src/utils/docHistory.js");
const { withPraeparate } = await import("../src/utils/praeparate.js");
const { checkHvForInvoice, hvAgreesRates, hvLayoutOf, hvDocLabel } = await import("../src/utils/hvRules.js");

const doc = (td, extra) => ({ id: "d1", treatmentDoc: td, ...extra });

test("a change keeps the old content with its time", () => {
  const a = doc({ notes: "alt", befund: "x" });
  const b = withHistory(a, doc({ notes: "neu", befund: "x" }), "2026-12-21T10:00:00.000Z");
  assert.deepEqual(b._history, [{ at: "2026-12-21T10:00:00.000Z", before: { notes: "alt" } }]);
  assert.equal(b.treatmentDoc.notes, "neu");
  assert.equal(b.lastModifiedAt, "2026-12-21T10:00:00.000Z");
});

test("the history cannot be dropped by an outdated copy", () => {
  const a = doc({ notes: "1" });
  const b = withHistory(a, doc({ notes: "2" }), "t1");
  const c = withHistory(b, doc({ notes: "3" }), "t2"); // copy without _history
  assert.deepEqual(c._history.map((h) => h.before.notes), ["1", "2"]);
  assert.deepEqual(withHistory(c, doc({ notes: "3" }))._history, c._history);
});

test("saving without a change adds nothing, also for records in the old format", () => {
  const legacy = { praeparat: "Bocouture", einheit: "SE", amount: "40", markers: [{ id: 5, x: 1, y: 2, amount: "40" }] };
  const same = withPraeparate({ ...legacy, notes: "", markers: [{ amount: "40", y: 2, x: 1 }] }, [{ name: "Bocouture", einheit: "SE", amount: "" }]);
  assert.equal(withHistory(doc(legacy), doc(same))._history, undefined);
});

test("Präparat and points are recorded once each, first entries as empty", () => {
  const a = withPraeparate({ markers: [{ x: 1, y: 2, amount: "4" }] }, [{ name: "Bocouture", einheit: "SE", charge: "A1" }]);
  const b = withPraeparate({ markers: [{ x: 1, y: 2, amount: "6" }], befund: "neu" }, [{ name: "Bocouture", einheit: "SE", charge: "B2" }]);
  const { before } = withHistory(doc(a), doc(b))._history[0];
  assert.deepEqual(Object.keys(before).sort(), ["befund", "markers", "praeparate"]);
  assert.equal(before.praeparate[0].charge, "A1");
  assert.equal(before.markers[0].amount, "4");
  assert.equal(before.befund, null);
});

test("Nachträge and Abschluss carry their own time and are recorded only when lost", () => {
  const n1 = { at: "t", text: "a" };
  assert.equal(withHistory(doc({}), doc({ abgeschlossenAm: "t", nachtraege: [n1] }))._history, undefined);
  assert.deepEqual(withHistory(doc({ nachtraege: [n1], abgeschlossenAm: "t" }), doc(null))._history[0].before, { nachtraege: [n1], abgeschlossenAm: "t" });
});

test("removed photos stay referenced", () => {
  const p = (id) => ({ id, art: "vorher", addedAt: "t" });
  const b = withHistory(doc({ photos: [p("a"), p("b")] }), doc({ photos: [p("b")] }));
  assert.deepEqual(photoIdsOf(b).sort(), ["a", "b"]);
});

test("a Kostenvoranschlag never counts as Honorarvereinbarung, old HVs keep their layout", () => {
  const signed = { _hvOnly: true, _signatures: { patient: "p", doctor: "d" }, invoiceMeta: { datum: "2026-01-01" }, lineItems: [] };
  assert.equal(checkHvForInvoice(signed, "2026-01-02", []).ok, true);
  assert.equal(checkHvForInvoice({ ...signed, _kvOnly: true }, "2026-01-02", []).reason, "missing");
  assert.equal(hvLayoutOf(signed), 1);
  assert.equal(hvLayoutOf({ ...signed, _hvLayout: 2 }), 2);
  assert.equal(hvDocLabel({ _hvOnly: true, _kvOnly: true }), "Kostenvoranschlag");
});

test("a Begründung is voluntary only for rates a signed HV agrees", () => {
  const hv = { _hvOnly: true, lineItems: [{ goaCode: "267", steigerung: 5 }, { goaCode: "5", steigerung: 2.3 }], _signatures: { patient: "x", doctor: "x" }, invoiceMeta: { datum: "2026-01-01" } };
  const at = "2026-01-02";
  assert.equal(hvAgreesRates(hv, at, [{ goaCode: "267", steigerung: 3.2 }]), true);
  assert.equal(hvAgreesRates(hv, at, [{ goaCode: "267", steigerung: 5 }]), true);
  assert.equal(hvAgreesRates(hv, at, [{ goaCode: "267", steigerung: 5 }, { goaCode: "5", steigerung: 3 }]), false);
  assert.equal(hvAgreesRates(hv, "2025-12-31", [{ goaCode: "267", steigerung: 3.2 }]), false);
  assert.equal(hvAgreesRates({ ...hv, _signatures: {} }, at, [{ goaCode: "267", steigerung: 3.2 }]), false);
  assert.equal(hvAgreesRates(null, at, [{ goaCode: "267", steigerung: 3.2 }]), false);
});

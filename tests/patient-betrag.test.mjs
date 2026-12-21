import { register } from "node:module";
register("./_resolve-hooks.mjs", import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";

const { patientBetragStr, patientBetragRechenweg } = await import("../src/utils/patientBetrag.js");
const { withPraeparate, getPraeparate } = await import("../src/utils/praeparate.js");
const { nachsorgeLabels } = await import("../src/utils/nachsorge.js");

const bocouture = { name: "Bocouture", einheit: "SE", preisProEinheit: "2,5" };

test("a typed amount stays as typed", () => {
  assert.equal(patientBetragStr({ patientBetrag: " 45 " }), "45");
  assert.equal(patientBetragRechenweg({ patientBetrag: "45" }), "");
  assert.equal(patientBetragStr(undefined), "");
});

test("price per unit follows the documented points", () => {
  const td = { patientBetragModus: "einheit", patientBetrag: "45", praeparate: [bocouture], markers: [{ amount: "4" }, { amount: "6 x 6" }, { kind: "guide", to: [] }] };
  assert.equal(patientBetragStr(td), "100,00");
  assert.equal(patientBetragRechenweg(td), "40 SE × 2,50 €");
  assert.equal(patientBetragStr({ ...td, markers: [{ amount: "10" }] }), "25,00");
  assert.equal(patientBetragStr({ ...td, markers: [] }), "");
});

test("without points the typed Menge counts; several Präparate are summed", () => {
  const td = { patientBetragModus: "einheit", markers: [], praeparate: [{ ...bocouture, amount: "8,4" }, { name: "Filler", einheit: "ml", amount: "1", preisProEinheit: "80" }] };
  assert.equal(patientBetragStr(td), "101,00");
  assert.equal(patientBetragRechenweg(td), "Bocouture 8,4 SE × 2,50 € + Filler 1 ml × 80,00 €");
});

test("the price survives saving and loading", () => {
  const saved = withPraeparate({ markers: [] }, [{ ...bocouture, amount: "10" }]);
  assert.equal(getPraeparate(saved)[0].preisProEinheit, "2,5");
});

test("Nachsorge labels come in list order, unknown keys are ignored", () => {
  assert.deepEqual(nachsorgeLabels({ nachsorge: ["massage", "x", "sport"] }), ["24 Stunden kein Sport, keine Sauna, kein Alkohol", "Behandelte Areale nicht massieren oder reiben"]);
  assert.deepEqual(nachsorgeLabels({}), []);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import * as hooks from "./_resolve-hooks.mjs";

registerHooks(hooks);
const { buildLineItems, calcWeightedForGesamt } = await import("../src/utils/helpers.js");
const { checkHvForInvoice, hvZuschlaege, isWeekendDate, defaultZuschlaegeFromHv, maxGesamtAgreed, exceedsAgreedRates, zuschlagDNeedsFeiertag, hvConfirmsFeiertag } = await import("../src/utils/hvRules.js");

// EPHIA course Termin: Präparat provided (0 €), Kleinunternehmer, Richtpreis 99 €
const itemsFor = (gesamt, zuschlaege) => buildLineItems("Relfydess", 65, 0, zuschlaege, [],
  calcWeightedForGesamt(gesamt, 65, 0, zuschlaege, [], true, false), "SE", false);
const signedHv = (zuschlaege) => ({
  _hvOnly: true,
  lineItems: itemsFor(99, zuschlaege),
  selectedZuschlaege: zuschlaege,
  _signatures: { patient: "p", doctor: "d" },
  _signedAt: { patient: "2026-12-31T09:00:00", doctor: "2026-12-31T09:05:00" },
});
const THURSDAY = "2026-12-31";
const SATURDAY = "2027-01-02";

test("the Zuschläge of an HV are read from the saved selection or from its lines", () => {
  assert.deepEqual(hvZuschlaege(signedHv(["D"])), ["D"]);
  assert.deepEqual(hvZuschlaege({ lineItems: itemsFor(99, ["A", "D"]) }), ["A", "D"]);
  assert.deepEqual(hvZuschlaege(signedHv([])), []);
  assert.deepEqual(hvZuschlaege(null), []);
});

test("Saturday and Sunday count as weekend, other days and empty dates do not", () => {
  assert.equal(isWeekendDate(SATURDAY), true);
  assert.equal(isWeekendDate("2027-01-03"), true);
  assert.equal(isWeekendDate(THURSDAY), false);
  assert.equal(isWeekendDate(""), false);
  assert.equal(isWeekendDate(null), false);
});

test("Zuschlag D is taken over on a weekend only, the others always", () => {
  assert.deepEqual(defaultZuschlaegeFromHv(signedHv(["A", "D"]), SATURDAY), ["A", "D"]);
  assert.deepEqual(defaultZuschlaegeFromHv(signedHv(["A", "D"]), THURSDAY), ["A"]);
  assert.deepEqual(defaultZuschlaegeFromHv(signedHv(["D"]), THURSDAY), []);
});

test("without the HV's Zuschlag the same total needs higher rates than agreed", () => {
  const hv = signedHv(["D"]);
  const check = checkHvForInvoice(hv, THURSDAY, itemsFor(99, []));
  assert.equal(check.ok, false);
  assert.equal(check.reason, "exceeds");
});

test("with the HV's Zuschlag the Rechnung for the same total is covered", () => {
  const hv = signedHv(["D"]);
  assert.equal(checkHvForInvoice(hv, SATURDAY, itemsFor(99, ["D"])).ok, true);
});

test("leaving Zuschlag D out, the total minus the Zuschlag stays within the agreed rates", () => {
  const hv = signedHv(["D"]);
  const zuschlagD = itemsFor(99, ["D"]).find((it) => it.isZuschlag).betrag;
  assert.equal(zuschlagD, 12.82);
  const max = maxGesamtAgreed((g) => itemsFor(g, []), 99, hv, Math.round((99 - zuschlagD) * 100) / 100);
  assert.equal(max, 86.18);
  assert.equal(checkHvForInvoice(hv, THURSDAY, itemsFor(max, [])).ok, true);
});

// The rates of GOÄ 1 and 5 are rounded and 267 takes the rest, so the search can stop a few cents early
test("without a preferred amount the search still lands within the agreed rates", () => {
  const hv = signedHv(["D"]);
  const max = maxGesamtAgreed((g) => itemsFor(g, []), 99, hv);
  assert.ok(max > 85.9 && max <= 86.2, `got ${max}`);
  assert.equal(exceedsAgreedRates(hv, itemsFor(max, [])), false);
});

test("an amount already within the agreed rates is returned unchanged", () => {
  const hv = signedHv([]);
  assert.equal(maxGesamtAgreed((g) => itemsFor(g, []), 99, hv), 99);
});

test("Zuschlag D on a known day that is not Sa/So needs the Feiertag confirmation", () => {
  assert.equal(zuschlagDNeedsFeiertag(["D"], THURSDAY), true);
  assert.equal(zuschlagDNeedsFeiertag(["A", "D"], THURSDAY), true);
  assert.equal(zuschlagDNeedsFeiertag(["D"], SATURDAY), false);
  assert.equal(zuschlagDNeedsFeiertag(["A"], THURSDAY), false);
  assert.equal(zuschlagDNeedsFeiertag(["D"], ""), false);
  assert.equal(zuschlagDNeedsFeiertag(undefined, THURSDAY), false);
});

test("a Feiertag confirmed in the HV carries Zuschlag D into the Rechnung for that day only", () => {
  const hv = { ...signedHv(["D"]), zuschlagDFeiertag: true, invoiceMeta: { datum: THURSDAY } };
  assert.equal(hvConfirmsFeiertag(hv, THURSDAY), true);
  assert.deepEqual(defaultZuschlaegeFromHv(hv, THURSDAY), ["D"]);
  assert.equal(hvConfirmsFeiertag(hv, "2027-01-04"), false);
  assert.deepEqual(defaultZuschlaegeFromHv(hv, "2027-01-04"), []);
  assert.equal(hvConfirmsFeiertag(signedHv(["D"]), THURSDAY), false);
});

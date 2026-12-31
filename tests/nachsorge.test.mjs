import { test } from "node:test";
import assert from "node:assert/strict";
import { NACHSORGE, nachsorgeOptions, nachsorgeLabels, nachsorgeProgress } from "../src/utils/nachsorge.js";

test("the outdated '4 Stunden aufrecht' advice is no longer offered", () => {
  assert.equal(NACHSORGE.some(([k]) => k === "aufrecht"), false);
  assert.deepEqual(nachsorgeOptions({}).map(([k]) => k), ["sport", "massage", "warnzeichen", "blatt"]);
  assert.deepEqual(nachsorgeOptions(null).map(([k]) => k), ["sport", "massage", "warnzeichen", "blatt"]);
  assert.equal(nachsorgeProgress({ nachsorge: ["sport", "massage"] }), "2/4");
  assert.equal(nachsorgeProgress({}), "0/4");
});

test("a record that has it ticked keeps showing and printing it", () => {
  const old = { nachsorge: ["aufrecht", "sport"] };
  assert.deepEqual(nachsorgeOptions(old).map(([k]) => k), ["aufrecht", "sport", "massage", "warnzeichen", "blatt"]);
  assert.deepEqual(nachsorgeLabels(old), ["4 Stunden aufrecht bleiben, nicht hinlegen", "24 Stunden kein Sport, keine Sauna, kein Alkohol"]);
  assert.equal(nachsorgeProgress(old), "2/5");
});

test("labels follow the list order and ignore unknown keys", () => {
  assert.deepEqual(nachsorgeLabels({ nachsorge: ["blatt", "unbekannt", "massage"] }), ["Behandelte Areale nicht massieren oder reiben", "Nachsorgeblatt mitgegeben"]);
  assert.deepEqual(nachsorgeLabels({}), []);
});

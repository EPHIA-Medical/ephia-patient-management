import { test } from "node:test";
import assert from "node:assert/strict";
import { nameInitial, initialsInOrder } from "../src/utils/patientLetters.js";

test("the initial follows the list's sort order", () => {
  assert.equal(nameInitial("Beispiel"), "B");
  assert.equal(nameInitial("beispiel"), "B");
  assert.equal(nameInitial("  Özdemir"), "O");
  assert.equal(nameInitial("Ärmel"), "A");
  assert.equal(nameInitial("Élise"), "E");
  assert.equal(nameInitial("ßen"), "S");
});

test("no letter means '#'", () => {
  for (const n of ["", "   ", null, undefined, "123", "-Test", "(ohne)"]) assert.equal(nameInitial(n), "#", String(n));
});

test("initials of a sorted list, each once, in list order", () => {
  assert.deepEqual(initialsInOrder(["Ahorn", "Birke", "buche", "Buchsbaum", "Catalpa", ""]), ["A", "B", "C", "#"]);
  assert.deepEqual(initialsInOrder(["Catalpa", "buche", "Ahorn"]), ["C", "B", "A"]);
  assert.deepEqual(initialsInOrder([]), []);
});

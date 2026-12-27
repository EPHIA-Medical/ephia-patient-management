import test from "node:test";
import assert from "node:assert/strict";
import { nextTermine } from "../src/utils/nextTermin.js";

const today = "2027-01-10";

test("planned Behandlungen give the next Termin, past ones do not", () => {
  const m = nextTermine([{ id: "p1", data: {} }, { id: "p2", data: {} }], [
    { _patientId: "p1", datum: "2027-01-20", zeit: "09:00", titel: "Kontrolle" },
    { _patientId: "p1", datum: "2027-01-12", zeit: "14:00", titel: "Botulinum" },
    { _patientId: "p1", datum: "2027-01-12", zeit: "08:30", titel: "Beratung" },
    { _patientId: "p2", datum: "2027-01-09", zeit: "10:00", titel: "war gestern" },
  ], today);
  assert.deepEqual(m.get("p1"), { datum: "2027-01-12", zeit: "08:30", titel: "Beratung", ort: "" });
  assert.equal(m.has("p2"), false);
});

test("today counts, and the earlier of course day and Behandlung wins", () => {
  const patients = [{ id: "p1", data: { kurstermine: [{ ref: "a", datum: "2027-01-11", uhrzeit: "10:00", kurs: "Grundkurs Botulinum", behandlung: "Botulinum", ort: "Berlin" }] } }];
  assert.equal(nextTermine(patients, [{ _patientId: "p1", datum: today, zeit: "", titel: "" }], today).get("p1").datum, today);
  assert.deepEqual(nextTermine(patients, [{ _patientId: "p1", datum: "2027-02-01", zeit: "09:00" }], today).get("p1"),
    { datum: "2027-01-11", zeit: "10:00", titel: "Botulinum", ort: "Berlin" });
});

test("encrypted or empty input yields nothing", () => {
  assert.equal(nextTermine([{ id: "p1", data: "ciphertext" }], [{ _patientId: "p1" }, { datum: "2027-02-01" }], today).size, 0);
  assert.equal(nextTermine(undefined, undefined, today).size, 0);
});

test("upcomingTermine lists every appointment from today on, a course day only once", async () => {
  const { upcomingTermine } = await import("../src/utils/nextTermin.js");
  const patients = [
    { id: "p1", data: { kurstermine: [
      { ref: "a", datum: "2027-01-12", uhrzeit: "10:00", behandlung: "Botulinum", kurs: "Grundkurs Botulinum", ort: "Berlin" },
      { ref: "old", datum: "2027-01-15", uhrzeit: "09:00", behandlung: "Filler", ort: "Berlin" },
      { ref: "past", datum: "2027-01-01", uhrzeit: "09:00" },
    ] } },
    { id: "p2", data: "ciphertext" },
  ];
  const beh = [
    { _id: "b1", _patientId: "p1", datum: "2027-01-12", zeit: "10:00", titel: "Botulinum", kursRef: "a" },
    { _id: "b2", _patientId: "p2", datum: "2027-01-12", zeit: "", titel: "Kontrolle" },
    { _id: "b3", _patientId: "p2", datum: "2027-01-10", zeit: "08:00", titel: "Heute" },
    { _id: "b4", _patientId: "p2", datum: "2027-01-09", zeit: "08:00", titel: "Gestern" },
  ];
  const list = upcomingTermine(patients, beh, today);
  assert.deepEqual(list.map((t) => t.key), ["b:b3", "b:b1", "b:b2", "k:p1:old"]);
  assert.equal(list[1].kurs, true);
  assert.equal(list[2].kurs, false);
  assert.equal(list[3].behandlungId, null);
  assert.equal(list[3].ort, "Berlin");
});

test("upcomingTermine without a day returns past appointments too", async () => {
  const { upcomingTermine } = await import("../src/utils/nextTermin.js");
  const list = upcomingTermine(
    [{ id: "p1", data: { kurstermine: [{ ref: "past", datum: "2027-01-01", uhrzeit: "09:00" }] } }],
    [{ _id: "b1", _patientId: "p1", datum: "2027-01-09", zeit: "08:00" }, { _id: "b2", _patientId: "p1", datum: "2027-01-20", zeit: "" }],
  );
  assert.deepEqual(list.map((t) => t.key), ["k:p1:past", "b:b1", "b:b2"]);
});

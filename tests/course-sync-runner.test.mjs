import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./_resolve-hooks.mjs", import.meta.url);

const { runCourseSyncOnce, courseSyncNotice } = await import("../src/lib/courseSyncRunner.js");
const { generateCourseSyncKeyPair, sealCourseSyncPrivateKey, encryptInboxEntry } = await import("../src/lib/courseSync.js");
const { generateMEK, decryptData, encryptData, computePatientHash } = await import("../src/lib/crypto.js");

const USER = "11111111-2222-3333-4444-555555555555";
const payload = (over = {}) => ({
  v: 1,
  patient: { vorname: "Test", nachname: "Person", email: "test.person@example.com", phone: "", address1: "Musterstraße 1", address2: "10115 Berlin", country: "Deutschland", ...over.patient },
  kurs: { datum: "2027-01-12", uhrzeit: "10:30", titel: "Grundkurs Botulinum", behandlung: "Botulinum", ort: "Berlin", ...over.kurs },
});

let mek, pair, db, seq;

// A PostgREST stand-in for exactly the calls the runner makes.
function fakeFetch(url, init = {}) {
  const u = new URL(url);
  const table = u.pathname.split("/").pop();
  const method = init.method || "GET";
  const rows = db[table];
  const match = (row) => [...u.searchParams.entries()].every(([k, v]) => {
    if (["select", "limit", "order"].includes(k)) return true;
    if (k === "or") return row.revoked_at != null || row.ciphertext != null;
    if (v === "not.is.null") return row[k] != null;
    if (v.startsWith("eq.")) return String(row[k]) === v.slice(3);
    if (v.startsWith("neq.")) return String(row[k]) !== v.slice(4);
    throw new Error(`fake: unsupported filter ${k}=${v}`);
  });
  const respond = (body) => Promise.resolve(new Response(body == null ? "" : JSON.stringify(body), { status: 200 }));
  if (method === "GET") return respond(rows.filter(match));
  if (method === "POST") {
    const row = { id: `new-${++seq}`, ...JSON.parse(init.body) };
    rows.push(row);
    return respond([row]);
  }
  if (method === "PATCH") {
    const hit = rows.filter(match);
    hit.forEach((r) => Object.assign(r, JSON.parse(init.body)));
    return respond(null);
  }
  if (method === "DELETE") {
    db[table] = rows.filter((r) => !match(r));
    return respond(null);
  }
  throw new Error(`fake: ${method}`);
}

async function inboxRow(ref, body, extra = {}) {
  return { id: `in-${ref}`, user_id: USER, ref, tag: "t1", revoked_at: null, imported_tag: null, patient_id: null, created_patient: false, ...(await encryptInboxEntry(pair.publicKeySpki, USER, ref, body)), ...extra };
}

const patientData = async (id) => {
  const rec = db.patients.find((p) => p.id === id);
  return rec ? decryptData(rec.data, rec.iv, mek) : null;
};
const run = (opts = {}) => runCourseSyncOnce({ userId: USER, token: "tok", mek, ...opts });

before(async () => {
  mek = await generateMEK();
  pair = await generateCourseSyncKeyPair();
  globalThis.fetch = fakeFetch;
});

beforeEach(async () => {
  seq = 0;
  db = {
    profiles: [{ id: USER, ...(await sealCourseSyncPrivateKey(pair.privateKeyPkcs8, mek)) }],
    course_patient_inbox: [],
    patients: [],
    behandlungen: [],
    documents: [],
    activity_log: [],
  };
});

test("a booking becomes an encrypted patient and the entry loses its content", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  assert.deepEqual(await run(), { added: 1, merged: 0, updated: 0, removed: 0, kept: 0 });
  assert.equal(db.patients.length, 1);
  const rec = db.patients[0];
  assert.equal(rec.encryption_version, 1);
  assert.ok(!rec.data.includes("Person"));
  assert.equal((await patientData(rec.id)).kurstermine[0].ref, "b1");
  const row = db.course_patient_inbox[0];
  assert.equal(row.ciphertext, null);
  assert.equal(row.wrapped_key, null);
  assert.equal(row.imported_tag, "t1");
  assert.equal(row.patient_id, rec.id);
  assert.equal(row.created_patient, true);
  // Nothing left to do on the next pass
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 0, kept: 0 });
  assert.equal(db.patients.length, 1);
});

test("a cancelled booking removes the untouched patient it created", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 1, kept: 0 });
  assert.equal(db.patients.length, 0);
  assert.equal(db.course_patient_inbox.length, 0);
});

test("a patient with a Behandlung, a document or own data stays", async () => {
  for (const touch of ["behandlung", "document", "data", "local"]) {
    db.course_patient_inbox = [await inboxRow("b1", payload())];
    db.patients = []; db.behandlungen = []; db.documents = [];
    await run();
    const id = db.patients[0].id;
    if (touch === "behandlung") db.behandlungen.push({ id: "beh1", patient_id: id });
    if (touch === "document") db.documents.push({ id: "doc1", patient_id: id });
    if (touch === "data") {
      const { ciphertext, iv } = await encryptData({ ...(await patientData(id)), note: "Allergie" }, mek);
      Object.assign(db.patients[0], { data: ciphertext, iv });
    }
    Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
    const counts = await run({ hasLocalRecords: () => touch === "local" });
    assert.deepEqual(counts, { added: 0, merged: 0, updated: 0, removed: 0, kept: 1 }, touch);
    assert.equal(db.patients.length, 1, touch);
    assert.equal((await patientData(id)).kurstermine, undefined, touch);
    assert.equal(db.course_patient_inbox.length, 0, touch);
  }
});

test("a booking of an existing patient is merged and never deleted on cancel", async () => {
  const own = { vorname: "Testine", nachname: "Person", email: "test.person@example.com", phone: "", address1: "", address2: "", country: "Deutschland" };
  const hash = await computePatientHash(own.email, mek);
  const { ciphertext, iv } = await encryptData(own, mek);
  db.patients.push({ id: "own-1", user_id: USER, patient_hash: hash, email: hash, data: ciphertext, iv, encryption_version: 1 });
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  assert.deepEqual(await run(), { added: 0, merged: 1, updated: 0, removed: 0, kept: 0 });
  assert.equal(db.patients.length, 1);
  const merged = await patientData("own-1");
  assert.equal(merged.vorname, "Testine");
  assert.equal(merged.address1, "Musterstraße 1");
  assert.equal(db.course_patient_inbox[0].created_patient, false);

  Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 0, kept: 1 });
  assert.equal(db.patients.length, 1);
});

test("a patient booked on two course days survives the first cancellation and goes with the last", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  db.course_patient_inbox.push(await inboxRow("b2", payload({ kurs: { datum: "2027-02-09" } })));
  assert.deepEqual(await run(), { added: 0, merged: 1, updated: 0, removed: 0, kept: 0 });
  const id = db.patients[0].id;
  assert.equal((await patientData(id)).kurstermine.length, 2);

  Object.assign(db.course_patient_inbox.find((r) => r.ref === "b1"), { revoked_at: "2027-01-02T00:00:00Z" });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 0, kept: 1 });
  assert.equal(db.patients.length, 1);
  assert.deepEqual((await patientData(id)).kurstermine.map((t) => t.ref), ["b2"]);
  assert.equal(db.course_patient_inbox.find((r) => r.ref === "b2").created_patient, true);

  Object.assign(db.course_patient_inbox.find((r) => r.ref === "b2"), { revoked_at: "2027-01-03T00:00:00Z" });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 1, kept: 0 });
  assert.equal(db.patients.length, 0);
});

test("both bookings of one patient cancelled before the same pass: the patient goes", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  db.course_patient_inbox.push(await inboxRow("b2", payload({ kurs: { datum: "2027-02-09" } })));
  await run();
  for (const r of db.course_patient_inbox) r.revoked_at = "2027-01-02T00:00:00Z";
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 1, kept: 1 });
  assert.equal(db.patients.length, 0);
  assert.equal(db.course_patient_inbox.length, 0);
});

test("an entry without an e-mail address never merges by name", async () => {
  const own = { vorname: "Test", nachname: "Person", email: "", phone: "", address1: "", address2: "", country: "Deutschland" };
  const hash = await computePatientHash("test|person", mek);
  const { ciphertext, iv } = await encryptData(own, mek);
  db.patients.push({ id: "own-1", user_id: USER, patient_hash: hash, email: hash, data: ciphertext, iv, encryption_version: 1 });
  db.course_patient_inbox.push(await inboxRow("b1", payload({ patient: { email: "" } })));
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 0, kept: 0 });
  assert.equal(db.patients.length, 1);
  assert.equal((await patientData("own-1")).kurstermine, undefined);
  assert.equal(db.course_patient_inbox[0].patient_id, null);
});

test("a moved booking updates the same patient", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  const id = db.patients[0].id;
  Object.assign(db.course_patient_inbox[0], await encryptInboxEntry(pair.publicKeySpki, USER, "b1", payload({ kurs: { uhrzeit: "14:00" } })), { tag: "t2" });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 1, removed: 0, kept: 0 });
  assert.equal(db.patients.length, 1);
  assert.equal((await patientData(id)).kurstermine[0].uhrzeit, "14:00");
  assert.equal(db.course_patient_inbox[0].imported_tag, "t2");
});

test("a patient the practice deleted is not brought back by a changed booking", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  db.patients = [];
  Object.assign(db.course_patient_inbox[0], await encryptInboxEntry(pair.publicKeySpki, USER, "b1", payload({ kurs: { uhrzeit: "14:00" } })), { tag: "t2" });
  await run();
  assert.equal(db.patients.length, 0);
  assert.equal(db.course_patient_inbox[0].ciphertext, null);
});

test("a revoked entry that never became a patient just disappears", async () => {
  db.course_patient_inbox.push({ id: "in-x", user_id: USER, ref: "b9", tag: "t1", revoked_at: "2027-01-02T00:00:00Z", ciphertext: null, wrapped_key: null, iv: null, patient_id: null, created_patient: false });
  assert.deepEqual(await run(), { added: 0, merged: 0, updated: 0, removed: 0, kept: 0 });
  assert.equal(db.course_patient_inbox.length, 0);
});

test("one unreadable entry does not stop the others", async () => {
  db.course_patient_inbox.push({ ...(await inboxRow("bad", payload())), ciphertext: "AAAA" });
  db.course_patient_inbox.push(await inboxRow("b2", payload({ patient: { email: "zweite.person@example.com" } })));
  const counts = await run();
  assert.equal(counts.added, 1);
  assert.equal(db.course_patient_inbox.find((r) => r.ref === "bad").imported_tag, null);
});

test("the notice names what changed", () => {
  assert.equal(courseSyncNotice({ added: 1, removed: 0 }), "1 Patient:in aus Deinem Kurs hinzugefügt");
  assert.equal(courseSyncNotice({ added: 2, removed: 1 }), "2 Patient:innen aus Deinem Kurs hinzugefügt, 1 stornierte Buchung entfernt");
  assert.equal(courseSyncNotice({ added: 0, removed: 0 }), "");
  assert.equal(courseSyncNotice({ added: 0, merged: 1, removed: 0 }), "1 bestehende Patient:in um einen Kurstermin ergänzt");
});

// ── planned Behandlung per booking ──

const behData = async (rec) => decryptData(rec.data, rec.iv, mek);

test("a booking also creates an encrypted planned Behandlung with the treatment as Titel", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  assert.equal(db.behandlungen.length, 1);
  const rec = db.behandlungen[0];
  assert.equal(rec.patient_id, db.patients[0].id);
  assert.equal(rec.user_id, USER);
  assert.equal(typeof rec.data, "string");
  assert.ok(!rec.data.includes("Botulinum"));
  assert.deepEqual(await behData(rec), { datum: "2027-01-12", zeit: "10:30", titel: "Botulinum", status: "planned", kursRef: "b1" });
  await run();
  assert.equal(db.behandlungen.length, 1);
});

test("a cancellation deletes the untouched Behandlung together with the patient", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
  assert.equal((await run()).removed, 1);
  assert.equal(db.behandlungen.length, 0);
  assert.equal(db.patients.length, 0);
});

test("a Behandlung that was worked on, or has a document, survives the cancellation and keeps the patient", async () => {
  for (const touch of ["notiz", "status", "document"]) {
    db.course_patient_inbox = [await inboxRow("b1", payload())];
    db.patients = []; db.behandlungen = []; db.documents = [];
    await run();
    const rec = db.behandlungen[0];
    if (touch === "document") db.documents.push({ id: "doc1", patient_id: rec.patient_id, behandlung_id: rec.id });
    else {
      const data = await behData(rec);
      const { ciphertext, iv } = await encryptData(touch === "notiz" ? { ...data, notiz: "kommt später" } : { ...data, status: "done" }, mek);
      Object.assign(rec, { data: ciphertext, iv });
    }
    Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
    assert.equal((await run()).kept, 1, touch);
    assert.equal(db.behandlungen.length, 1, touch);
    assert.equal(db.patients.length, 1, touch);
  }
});

test("a changed booking moves the Behandlung, but not values the practice changed", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  const rec = db.behandlungen[0];
  const { ciphertext, iv } = await encryptData({ ...(await behData(rec)), titel: "Botulinum Stirn" }, mek);
  Object.assign(rec, { data: ciphertext, iv });
  Object.assign(db.course_patient_inbox[0], { tag: "t2", ...(await encryptInboxEntry(pair.publicKeySpki, USER, "b1", payload({ kurs: { uhrzeit: "14:00", behandlung: "Filler" } }))) });
  assert.equal((await run()).updated, 1);
  assert.equal(db.behandlungen.length, 1);
  assert.deepEqual(await behData(rec), { datum: "2027-01-12", zeit: "14:00", titel: "Botulinum Stirn", status: "planned", kursRef: "b1" });
});

test("a Behandlung the practice deleted is not brought back by a changed booking", async () => {
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  db.behandlungen = [];
  Object.assign(db.course_patient_inbox[0], { tag: "t2", ...(await encryptInboxEntry(pair.publicKeySpki, USER, "b1", payload({ kurs: { uhrzeit: "14:00" } }))) });
  await run();
  assert.equal(db.behandlungen.length, 0);
});

test("a booking of an existing patient gets its Behandlung too; on cancel only that goes", async () => {
  const own = { vorname: "Testine", nachname: "Person", email: "test.person@example.com", phone: "", address1: "", address2: "", country: "Deutschland" };
  const hash = await computePatientHash(own.email, mek);
  const { ciphertext, iv } = await encryptData(own, mek);
  db.patients.push({ id: "own-1", user_id: USER, patient_hash: hash, email: hash, data: ciphertext, iv, encryption_version: 1 });
  db.behandlungen.push({ id: "own-beh", patient_id: "own-1", ...(await (async () => { const e = await encryptData({ datum: "2026-11-01", zeit: "", titel: "Eigene", status: "planned" }, mek); return { data: e.ciphertext, iv: e.iv, encryption_version: 2 }; })()) });
  db.course_patient_inbox.push(await inboxRow("b1", payload()));
  await run();
  assert.equal(db.behandlungen.length, 2);
  Object.assign(db.course_patient_inbox[0], { revoked_at: "2027-01-02T00:00:00Z" });
  await run();
  assert.deepEqual(db.behandlungen.map((b) => b.id), ["own-beh"]);
  assert.equal(db.patients.length, 1);
});

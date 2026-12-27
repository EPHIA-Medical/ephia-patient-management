import { test } from "node:test";
import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import {
  generateCourseSyncKeyPair, sealCourseSyncPrivateKey, openCourseSyncPrivateKey, decryptInboxEntry, encryptInboxEntry,
  newLinkCode, linkCodeHash, mergeCoursePatient, removeKurstermin, isUntouchedCoursePatient, upcomingKurstermin, inboxAction,
} from "../src/lib/courseSync.js";
import { generateMEK } from "../src/lib/crypto.js";

const USER = "11111111-2222-3333-4444-555555555555";
const REF = "booking-1";
const PAYLOAD = {
  v: 1,
  patient: { vorname: "Test", nachname: "Person", email: "test.person@example.com", phone: "+49 30 000000", address1: "Musterstraße 1", address2: "10115 Berlin", country: "Deutschland" },
  kurs: { datum: "2027-01-12", uhrzeit: "10:30", titel: "Grundkurs Botulinum", behandlung: "Botulinum", ort: "Berlin" },
};

// One key pair for the whole file: 3072-bit generation is slow.
const keysPromise = (async () => {
  const mek = await generateMEK();
  const pair = await generateCourseSyncKeyPair();
  const sealed = await sealCourseSyncPrivateKey(pair.privateKeyPkcs8, mek);
  const priv = await openCourseSyncPrivateKey(sealed.course_sync_private_key, sealed.course_sync_private_key_iv, mek);
  return { mek, pair, sealed, priv };
})();

test("the private key only opens with the MEK", async () => {
  const { sealed } = await keysPromise;
  assert.ok(!sealed.course_sync_private_key.includes("pkcs8"));
  await assert.rejects(openCourseSyncPrivateKey(sealed.course_sync_private_key, sealed.course_sync_private_key_iv, await generateMEK()));
});

test("an inbox entry round-trips", async () => {
  const { pair, priv } = await keysPromise;
  const row = { ref: REF, ...(await encryptInboxEntry(pair.publicKeySpki, USER, REF, PAYLOAD)) };
  assert.deepEqual(await decryptInboxEntry(priv, USER, row), PAYLOAD);
});

test("an entry is bound to its account and its booking", async () => {
  const { pair, priv } = await keysPromise;
  const row = { ref: REF, ...(await encryptInboxEntry(pair.publicKeySpki, USER, REF, PAYLOAD)) };
  await assert.rejects(decryptInboxEntry(priv, "99999999-2222-3333-4444-555555555555", row));
  await assert.rejects(decryptInboxEntry(priv, USER, { ...row, ref: "booking-2" }));
});

// The sender is ephia-admin (Node crypto, src/lib/pms-course-sync.ts). This
// repeats its exact steps so a change on either side breaks a test.
test("opens what Node's crypto encrypts the way ephia-admin does", async () => {
  const { pair, priv } = await keysPromise;
  const key = nodeCrypto.randomBytes(32);
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`${USER}|${REF}`, "utf8"));
  const body = Buffer.concat([cipher.update(JSON.stringify(PAYLOAD), "utf8"), cipher.final(), cipher.getAuthTag()]);
  const pub = nodeCrypto.createPublicKey({ key: Buffer.from(pair.publicKeySpki, "base64"), format: "der", type: "spki" });
  const wrapped = nodeCrypto.publicEncrypt(
    { key: pub, padding: nodeCrypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256", oaepLabel: Buffer.from(USER, "utf8") },
    key,
  );
  const row = { ref: REF, wrapped_key: wrapped.toString("base64"), iv: iv.toString("base64"), ciphertext: body.toString("base64") };
  assert.deepEqual(await decryptInboxEntry(priv, USER, row), PAYLOAD);
});

test("link codes are readable and hash like the API hashes them", async () => {
  const code = newLinkCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const expected = nodeCrypto.createHash("sha256").update(code.replace(/-/g, "")).digest("base64url");
  assert.equal(await linkCodeHash(code), expected);
  assert.equal(await linkCodeHash(code.toLowerCase().replace(/-/g, " ")), expected);
});

test("a new course patient gets the contact data and the course day", () => {
  const data = mergeCoursePatient(null, PAYLOAD, REF);
  assert.equal(data.vorname, "Test");
  assert.equal(data.address2, "10115 Berlin");
  assert.deepEqual(data.kurstermine, [{ ref: REF, datum: "2027-01-12", uhrzeit: "10:30", kurs: "Grundkurs Botulinum", behandlung: "Botulinum", ort: "Berlin" }]);
  assert.equal(isUntouchedCoursePatient(data), true);
});

test("an import never overwrites what the practice entered", () => {
  const own = { vorname: "Testine", nachname: "Person", email: "test.person@example.com", phone: "", note: "Allergie", geburtsdatum: "1990-01-01" };
  const data = mergeCoursePatient(own, PAYLOAD, REF);
  assert.equal(data.vorname, "Testine");
  assert.equal(data.phone, "+49 30 000000");
  assert.equal(data.note, "Allergie");
  assert.equal(isUntouchedCoursePatient(data), false);
});

test("a changed booking replaces its course day instead of adding one", () => {
  const first = mergeCoursePatient(null, PAYLOAD, REF);
  const moved = mergeCoursePatient(first, { ...PAYLOAD, kurs: { ...PAYLOAD.kurs, uhrzeit: "14:00" } }, REF);
  assert.equal(moved.kurstermine.length, 1);
  assert.equal(moved.kurstermine[0].uhrzeit, "14:00");
  const second = mergeCoursePatient(moved, { ...PAYLOAD, kurs: { ...PAYLOAD.kurs, datum: "2027-01-05" } }, "booking-0");
  assert.deepEqual(second.kurstermine.map((t) => t.ref), ["booking-0", REF]);
});

test("removing the course day leaves the rest of the patient alone", () => {
  const data = { ...mergeCoursePatient(null, PAYLOAD, REF), note: "x" };
  const after = removeKurstermin(data, REF);
  assert.equal(after.kurstermine, undefined);
  assert.equal(after.note, "x");
  assert.equal(after.vorname, "Test");
});

test("only a patient nobody worked on counts as untouched", () => {
  const base = mergeCoursePatient(null, PAYLOAD, REF);
  assert.equal(isUntouchedCoursePatient({ ...base, geburtsdatum: "", anamnese: {}, fotos: [] }), true);
  assert.equal(isUntouchedCoursePatient({ ...base, geburtsdatum: "1990-01-01" }), false);
  assert.equal(isUntouchedCoursePatient({ ...base, anamnese: { allergien: "Latex" } }), false);
  assert.equal(isUntouchedCoursePatient({ ...base, schwanger: false }), false);
  assert.equal(isUntouchedCoursePatient(null), false);
});

test("the next course day is today's or a later one", () => {
  const data = { kurstermine: [{ ref: "a", datum: "2027-01-05", uhrzeit: "10:00" }, { ref: "b", datum: "2027-01-12", uhrzeit: "09:00" }] };
  assert.equal(upcomingKurstermin(data, "2027-01-05").ref, "a");
  assert.equal(upcomingKurstermin(data, "2027-01-06").ref, "b");
  assert.equal(upcomingKurstermin(data, "2027-01-13"), null);
  assert.equal(upcomingKurstermin({}, "2027-01-01"), null);
});

test("inbox rows: revoked wins, unchanged content is only cleared", () => {
  const full = { tag: "t2", wrapped_key: "k", iv: "i", ciphertext: "c" };
  assert.equal(inboxAction({ ...full, revoked_at: "2027-01-01T00:00:00Z" }), "remove");
  assert.equal(inboxAction({ ...full, imported_tag: null }), "import");
  assert.equal(inboxAction({ ...full, imported_tag: "t1" }), "import");
  assert.equal(inboxAction({ ...full, imported_tag: "t2" }), "clear");
  assert.equal(inboxAction({ tag: "t2", imported_tag: "t2", ciphertext: null }), "skip");
});

test("the Richtpreis travels from the booking to the planned Behandlung", async () => {
  const { courseBehandlung, isUntouchedCourseBehandlung, updatedCourseBehandlung } = await import("../src/lib/courseSync.js");
  const withPrice = mergeCoursePatient(null, { ...PAYLOAD, kurs: { ...PAYLOAD.kurs, richtpreis_cents: 9900 } }, REF).kurstermine[0];
  assert.equal(withPrice.richtpreisCents, 9900);
  const beh = courseBehandlung(withPrice);
  assert.equal(beh.richtpreisCents, 9900);
  assert.equal(isUntouchedCourseBehandlung(beh), true);
  // Nonsense values are dropped, a missing price leaves the field out
  for (const bad of [-1, 0, 12.5, "9900", 1e9]) {
    assert.equal("richtpreisCents" in mergeCoursePatient(null, { ...PAYLOAD, kurs: { ...PAYLOAD.kurs, richtpreis_cents: bad } }, REF).kurstermine[0], false);
  }
  const without = mergeCoursePatient(null, PAYLOAD, REF).kurstermine[0];
  assert.equal("richtpreisCents" in courseBehandlung(without), false);
  // A price that arrives or changes later follows, also on a Behandlung with a note
  assert.equal(updatedCourseBehandlung({ ...courseBehandlung(without), notiz: "x" }, without, withPrice).richtpreisCents, 9900);
  assert.equal("richtpreisCents" in updatedCourseBehandlung(beh, withPrice, without), false);
  assert.equal(updatedCourseBehandlung(beh, withPrice, withPrice), null);
});

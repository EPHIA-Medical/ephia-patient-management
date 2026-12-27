// Course patients from admin.ephia.de ("EPHIA-Kurse verbinden", migration 0011).
//
// A Dozent:in connects this account to their profile in admin.ephia.de. From
// then on every Proband:in booked on one of their course days arrives here as
// a patient, and a cancelled booking takes its patient away again.
//
// E2EE: patients are encrypted with the MEK, which the server never has. So
// admin.ephia.de encrypts each booking to this account's own RSA key pair and
// drops it into the inbox table. The private key is stored encrypted with the
// MEK, so only a logged-in browser can open an inbox entry. It then saves the
// patient under the MEK like any other patient.
//
// Wire format of an inbox entry (the sender is ephia-admin, src/lib/pms-course-sync.ts):
//   wrapped_key  RSA-OAEP-SHA256(public key, 32-byte AES key), label = user id
//   iv           12 bytes
//   ciphertext   AES-256-GCM(JSON), additional data "<user id>|<ref>"
//   all base64. JSON: { v: 1, patient: {...}, kurs: {...} }
//
// This file holds the crypto and the pure rules; courseSyncRunner.js talks to
// Supabase.

import { encryptData, decryptData, bufToBase64, base64ToBuf } from "./crypto.js";

export const COURSE_SYNC_RSA_BITS = 3072;
export const LINK_CODE_MINUTES = 15;

const enc = new TextEncoder();
const dec = new TextDecoder();

// ── key pair ──

export async function generateCourseSyncKeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: COURSE_SYNC_RSA_BITS, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["encrypt", "decrypt"],
  );
  return {
    publicKeySpki: bufToBase64(await crypto.subtle.exportKey("spki", kp.publicKey)),
    privateKeyPkcs8: bufToBase64(await crypto.subtle.exportKey("pkcs8", kp.privateKey)),
  };
}

// The private key at rest: encrypted with the MEK, like every other record.
export async function sealCourseSyncPrivateKey(privateKeyPkcs8, mek) {
  const { ciphertext, iv } = await encryptData({ pkcs8: privateKeyPkcs8 }, mek);
  return { course_sync_private_key: ciphertext, course_sync_private_key_iv: iv };
}

export async function openCourseSyncPrivateKey(ciphertext, iv, mek) {
  const { pkcs8 } = await decryptData(ciphertext, iv, mek);
  return crypto.subtle.importKey("pkcs8", base64ToBuf(pkcs8), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
}

// ── inbox entries ──

const aadFor = (userId, ref) => enc.encode(`${userId}|${ref}`);

export async function decryptInboxEntry(privateKey, userId, row) {
  const rawKey = await crypto.subtle.decrypt({ name: "RSA-OAEP", label: enc.encode(userId) }, privateKey, base64ToBuf(row.wrapped_key));
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBuf(row.iv), additionalData: aadFor(userId, row.ref) },
    key,
    base64ToBuf(row.ciphertext),
  );
  const payload = JSON.parse(dec.decode(plain));
  if (!payload || payload.v !== 1 || typeof payload.patient !== "object" || !payload.patient) throw new Error("Unbekanntes Format");
  return payload;
}

// The sender's side, here for the tests: the app itself never encrypts entries.
export async function encryptInboxEntry(publicKeySpki, userId, ref, payload) {
  const pub = await crypto.subtle.importKey("spki", base64ToBuf(publicKeySpki), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aadFor(userId, ref) }, key, enc.encode(JSON.stringify(payload)));
  const wrapped = await crypto.subtle.encrypt({ name: "RSA-OAEP", label: enc.encode(userId) }, pub, await crypto.subtle.exportKey("raw", key));
  return { wrapped_key: bufToBase64(wrapped), iv: bufToBase64(iv.buffer), ciphertext: bufToBase64(ciphertext) };
}

// ── link code ──

// No 0/O and 1/I: the code is read off one screen and typed into another.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newLinkCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % 32]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

// Must match hashLinkCode() in api/src/lib/course-sync.ts.
export async function linkCodeHash(code) {
  const normal = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(normal));
  return bufToBase64(digest).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ── patient rules ──

// What an import writes. Everything else on a patient is the practice's own work.
export const COURSE_PATIENT_FIELDS = ["vorname", "nachname", "email", "phone", "address1", "address2", "country"];

const isEmpty = (v) => {
  if (v == null) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.values(v).every(isEmpty);
  return false; // numbers, booleans: somebody set them
};

const cleanStr = (v, max = 200) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

function kursterminFrom(ref, kurs) {
  const k = kurs && typeof kurs === "object" ? kurs : {};
  const termin = { ref, datum: cleanStr(k.datum, 10), uhrzeit: cleanStr(k.uhrzeit, 5), kurs: cleanStr(k.titel), behandlung: cleanStr(k.behandlung), ort: cleanStr(k.ort) };
  // Richtpreis of the course in cents, when it has one
  if (Number.isInteger(k.richtpreis_cents) && k.richtpreis_cents > 0 && k.richtpreis_cents < 10000000) termin.richtpreisCents = k.richtpreis_cents;
  return termin;
}

// The patient data after an import. `existing` is the stored record (or null
// for a new patient). Fields the practice already filled are never
// overwritten; the course day is added to (or updated in) `kurstermine`.
export function mergeCoursePatient(existing, payload, ref) {
  const base = existing && typeof existing === "object" ? { ...existing } : { country: "Deutschland" };
  for (const f of COURSE_PATIENT_FIELDS) {
    const incoming = cleanStr(payload.patient[f]);
    if (incoming && isEmpty(base[f])) base[f] = incoming;
    else if (base[f] == null) base[f] = "";
  }
  const termin = kursterminFrom(ref, payload.kurs);
  const others = (Array.isArray(base.kurstermine) ? base.kurstermine : []).filter((t) => t && t.ref !== ref);
  base.kurstermine = [...others, termin].sort((a, b) => `${a.datum} ${a.uhrzeit}`.localeCompare(`${b.datum} ${b.uhrzeit}`));
  return base;
}

// The patient data once a booking is gone but the patient stays.
export function removeKurstermin(data, ref) {
  if (!data || !Array.isArray(data.kurstermine)) return data;
  const kurstermine = data.kurstermine.filter((t) => t && t.ref !== ref);
  const next = { ...data, kurstermine };
  if (kurstermine.length === 0) delete next.kurstermine;
  return next;
}

// True when a patient the import created still holds nothing but what the
// import wrote: no Anamnese, note, photo or medical data. Only such a patient
// may be removed automatically, and only if no Behandlung or document exists
// (the runner checks that against the database).
export function isUntouchedCoursePatient(data) {
  if (!data || typeof data !== "object") return false;
  return Object.entries(data).every(([k, v]) => COURSE_PATIENT_FIELDS.includes(k) || k === "kurstermine" || isEmpty(v));
}

// The course day to show next to a patient: today's or the next one.
export function upcomingKurstermin(data, todayIso) {
  const list = data && Array.isArray(data.kurstermine) ? data.kurstermine : [];
  return list.filter((t) => t && t.datum && t.datum >= todayIso).sort((a, b) => `${a.datum} ${a.uhrzeit}`.localeCompare(`${b.datum} ${b.uhrzeit}`))[0] || null;
}

// ── planned Behandlung per course booking ──

// The Behandlung the import creates for a course day, so the Termin is ready
// for documentation. `kursRef` is how the import finds its own entry again.
export function courseBehandlung(termin) {
  const beh = { datum: termin.datum, zeit: termin.uhrzeit || "", titel: termin.behandlung || termin.kurs || "", status: "planned", kursRef: termin.ref };
  // Prefills the Honorarvereinbarung and the Rechnung of this Termin
  if (termin.richtpreisCents) beh.richtpreisCents = termin.richtpreisCents;
  return beh;
}

const COURSE_BEHANDLUNG_FIELDS = ["datum", "zeit", "titel", "status", "kursRef", "richtpreisCents"];

// True while a Behandlung of the import is exactly as created: still planned,
// nothing added. Only then may a cancellation delete it.
export function isUntouchedCourseBehandlung(data) {
  if (!data || typeof data !== "object" || !data.kursRef || data.status !== "planned") return false;
  return Object.entries(data).every(([k, v]) => COURSE_BEHANDLUNG_FIELDS.includes(k) || isEmpty(v));
}

// A changed booking (other time, other treatment) moves the Behandlung along,
// but only the values the practice has not changed itself. Returns the new
// data, or null if nothing changes.
export function updatedCourseBehandlung(data, prevTermin, termin) {
  const before = courseBehandlung(prevTermin);
  const after = courseBehandlung(termin);
  const next = { ...data };
  let changed = false;
  for (const f of ["datum", "zeit", "titel"]) {
    if ((data[f] || "") === before[f] && after[f] !== before[f]) { next[f] = after[f]; changed = true; }
  }
  // The Richtpreis is the course's, the practice cannot edit it here: always follows.
  if ((data.richtpreisCents || 0) !== (after.richtpreisCents || 0)) {
    if (after.richtpreisCents) next.richtpreisCents = after.richtpreisCents; else delete next.richtpreisCents;
    changed = true;
  }
  return changed ? next : null;
}

// What to do with one inbox row. Pure, so the order of the rules is testable.
//   "remove"  booking gone: delete the patient if the import made it and it is untouched
//   "import"  new or changed content
//   "clear"   content already imported (re-sent unchanged): just drop the ciphertext
//   "skip"    nothing to do
export function inboxAction(row) {
  if (row.revoked_at) return "remove";
  if (!row.ciphertext || !row.wrapped_key || !row.iv) return "skip";
  return row.imported_tag && row.imported_tag === row.tag ? "clear" : "import";
}

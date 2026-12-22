import { getPraeparate } from "./praeparate.js";

// ═══════════════════ Change history of a Behandlungsdoku (§ 630f Abs. 1 BGB) ═══════════════════
//
// Corrections are only allowed if the original content and the time of the change stay
// recognisable. Every saved change therefore appends to `_history` on the document:
//   { at: ISO time, before: { <treatmentDoc field>: <old value> } }
// It is part of the encrypted document, so it survives the JSON backup and restore.
// Entries are only ever appended; the app has no way to edit or remove them.

export const HISTORY_LABELS = {
  behandlungsDatum: "Behandlungsdatum", praeparate: "Präparate", markers: "Injektionspunkte", facePhoto: "Foto der Zeichnung",
  photos: "Fotos", notes: "Notizen", patientHinweis: "Hinweis für Patient:in", patientBetrag: "Betrag im Hinweis",
  patientBetragModus: "Art des Betrags", wunsch: "Wunsch der Patient:in", befund: "Befund", indikation: "Indikation",
  nadel: "Nadel / Kanüle", anaesthesie: "Anästhesie", technik: "Technik / Tiefe", vertraeglichkeit: "Verträglichkeit",
  vertraeglichkeitNotiz: "Details und Maßnahmen", nachsorge: "Nachsorge", kontrollDatum: "Kontrolltermin",
  nachtraege: "Nachträge", abgeschlossenAm: "Abschluss",
};

// Single fields that mirror the first Präparat (utils/praeparate.js); covered by "praeparate"
const MIRRORED = new Set(["praeparat", "einheit", "charge", "amount"]);
// Carry their own timestamps; only recorded if they would disappear
const OWN_TIMESTAMP = new Set(["nachtraege", "abgeschlossenAm"]);

const isEmpty = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0);
// Key order and temporary marker ids do not count as a change
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).filter((k) => k !== "id" || x.x === undefined).sort().map((k) => [k, x[k]])) : x));
const same = (a, b) => (isEmpty(a) && isEmpty(b)) || canon(a) === canon(b);

// The Präparate as documented; the amount is derived when points exist
const praepList = (td) => getPraeparate(td).map((p) => ((td.markers || []).length ? { ...p, amount: "" } : p));

export function changedBefore(prevTd, nextTd) {
  const prev = prevTd || {}, next = nextTd || {};
  const before = {};
  if (!same(praepList(prev), praepList(next))) before.praeparate = getPraeparate(prev);
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (k === "praeparate" || MIRRORED.has(k) || same(prev[k], next[k])) continue;
    if (OWN_TIMESTAMP.has(k) && !isEmpty(next[k]) && (k !== "nachtraege" || next[k].length >= (prev[k] || []).length)) continue;
    if (OWN_TIMESTAMP.has(k) && isEmpty(prev[k])) continue;
    before[k] = isEmpty(prev[k]) ? null : prev[k];
  }
  return before;
}

/**
 * Returns `updated` with the history of `previous` plus an entry for this change.
 * The history always comes from `previous`, so an outdated copy in a form cannot drop entries.
 */
export function withHistory(previous, updated, at = new Date().toISOString()) {
  if (!previous) return updated;
  const history = previous._history || [];
  const before = previous.treatmentDoc ? changedBefore(previous.treatmentDoc, updated.treatmentDoc) : {};
  if (Object.keys(before).length === 0) return history.length ? { ...updated, _history: history } : updated;
  return { ...updated, lastModifiedAt: at, _history: [...history, { at, before }] };
}

// Ids of all separately stored files of a document: photos (also removed ones that only the
// history still shows) and the parts of an uploaded Aufklärungsbogen
export function photoIdsOf(doc) {
  const lists = [doc?.treatmentDoc?.photos, ...(doc?._history || []).map((h) => h.before?.photos)];
  const uploaded = (doc?.consentUpload?.files || []).flatMap((f) => f.parts);
  return [...new Set([...lists.flatMap((l) => (l || []).map((p) => p.id)), ...uploaded])];
}

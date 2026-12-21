import { invoiceGesamt } from "./invoiceTotals";
import { getPraeparate } from "./praeparate";
import { todayLocal } from "./helpers";

// Figures for the Statistik page, computed in the browser from the decrypted documents.
//
// A treatment counts when it is documented: by a Behandlungsdoku or by a Rechnung that is not
// consultation-only. Documents of one Termin are one treatment; without a Termin, documents of
// the same patient on the same day are. Termine without such a document (planned, or only an
// Aufklärung) and dates in the future do not count.

const isDoku = (d) => !!(d._standalone || d._treatmentDocOnly || d._docType === "behandlungsdoku");
const isRechnung = (d) => !isDoku(d) && !d._consentForm && !d._hvOnly && d._docType !== "aufklaerung" && d._docType !== "hv";

const dayOf = (d) => String(
  (isDoku(d) ? d.treatmentDoc?.behandlungsDatum : d.invoiceMeta?.behandlungsdatum || d.treatmentDoc?.behandlungsDatum)
  || d.invoiceMeta?.datum || d.savedAt || d._createdAt || "").slice(0, 10);

const patientKey = (d) => {
  const id = d._patientId || d._patientDbId;
  if (id) return String(id);
  const p = d.patient || {};
  return [p.vorname, p.nachname, p.name, p.email].filter(Boolean).join("|").toLowerCase() || `doc:${d._supabaseId || d.id}`;
};

const namesOf = (d) => {
  const fromDoc = d.treatmentDoc ? getPraeparate(d.treatmentDoc).map((p) => p.name.trim()).filter(Boolean) : [];
  return fromDoc.length > 0 ? fromDoc : [(d.praeparat || "").trim()].filter(Boolean);
};

/** Documented treatments: [{ datum, patient, praeparate: [names] }], oldest first. */
export function countedTreatments(docs, today = todayLocal()) {
  const relevant = (docs || []).filter((d) => isDoku(d) || (isRechnung(d) && !d.beratungOnly));
  // A document outside a Termin joins the Termin of the same patient and day, if there is one
  const terminOfDay = new Map();
  relevant.forEach((d) => { if (d._behandlungId) terminOfDay.set(`${patientKey(d)}@${dayOf(d)}`, `t:${d._behandlungId}`); });
  const groups = new Map();
  relevant.forEach((d) => {
    const day = `${patientKey(d)}@${dayOf(d)}`;
    const key = d._behandlungId ? `t:${d._behandlungId}` : terminOfDay.get(day) || day;
    groups.set(key, [...(groups.get(key) || []), d]);
  });
  return [...groups.values()].map((list) => {
    const dokus = list.filter(isDoku);
    const lead = dokus.length > 0 ? dokus : list;
    const names = new Map();
    lead.flatMap(namesOf).forEach((n) => { if (!names.has(n.toLowerCase())) names.set(n.toLowerCase(), n); });
    return { datum: lead.map(dayOf).filter(Boolean).sort()[0] || "", patient: patientKey(list[0]), praeparate: [...names.values()] };
  }).filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.datum) && t.datum <= today)
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

/** Rechnungen by Rechnungsdatum: [{ datum, betrag, bezahlt }], gross as in the Dokumente list. */
export function countedInvoices(docs, kleinunternehmer = false) {
  return (docs || []).filter(isRechnung)
    .map((d) => ({ datum: String(d.invoiceMeta?.datum || "").slice(0, 10), betrag: invoiceGesamt(d, kleinunternehmer), bezahlt: d.paymentStatus === "bezahlt" }))
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.datum));
}

export const yearsOf = (...lists) => [...new Set(lists.flat().map((x) => x.datum.slice(0, 4)))].sort().reverse();

/** Twelve monthly sums of one year. */
export function perMonth(list, year, value = () => 1) {
  const out = Array(12).fill(0);
  list.forEach((x) => { if (x.datum.startsWith(`${year}-`)) out[Number(x.datum.slice(5, 7)) - 1] += value(x); });
  return out.map((v) => Math.round(v * 100) / 100);
}

/** Treatments per Präparat, most frequent first. One with two Präparate counts for both. */
export function perPraeparat(treatments) {
  const map = new Map();
  treatments.forEach((t) => (t.praeparate.length > 0 ? t.praeparate : ["Ohne Angabe"]).forEach((name) => {
    const e = map.get(name.toLowerCase()) || { name, count: 0 };
    e.count += 1;
    map.set(name.toLowerCase(), e);
  }));
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
}

// ═══════════════════ Honorarvereinbarung rules (§ 2 GOÄ) ═══════════════════
//
// Above 3,5-fach a Rechnung needs a Honorarvereinbarung that was agreed in
// writing BEFORE the treatment (§ 2 Abs. 2 GOÄ). An HV produced together with
// the invoice after the treatment does not count, so the app no longer
// creates one: the Rechnung has to be created from a signed HV.

export const HV_THRESHOLD = 3.5;

// Layout of the printed HV. 2 = only what § 2 Abs. 2 GOÄ allows (Nummer, Bezeichnung,
// Steigerungssatz, Betrag, Erstattungshinweis), so no Präparat or other costs. HVs without `_hvLayout` keep the old layout, because they
// may already have been signed in that form. Saving the form again moves them to the current layout.
// 3 = the total is called "Honorar gesamt", because Präparat and Sachkosten are not in it.
export const HV_LAYOUT = 3;
export const hvLayoutOf = (doc) => (doc && doc._hvLayout) || 1;

// Kostenvoranschläge are no longer created; the ones already saved stay viewable, never as an HV
export const isKostenvoranschlag = (doc) => !!(doc && doc._hvOnly && doc._kvOnly);
export const hvDocLabel = (doc) => (isKostenvoranschlag(doc) ? "Kostenvoranschlag" : "Honorarvereinbarung");

const localDate = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const maxSteigerung = (items) =>
  Math.max(0, ...(items || []).filter((it) => it.steigerung != null).map((it) => it.steigerung));

// Date (YYYY-MM-DD) on which the HV became fully signed, or null if it is not.
// HVs signed before signature times were recorded fall back to the HV's own date.
export function hvSignedDate(hv) {
  if (!hv) return null;
  if (hv._signedHvUpload) return localDate(hv._signedHvUpload.uploadedAt) || hv.invoiceMeta?.datum || null;
  const sigs = hv._signatures || {};
  if (!(sigs.patient && sigs.doctor)) return null;
  const at = hv._signedAt || {};
  if (at.patient && at.doctor) return localDate(at.patient > at.doctor ? at.patient : at.doctor);
  return hv.invoiceMeta?.datum || localDate(hv._createdAt || hv.savedAt) || null;
}

// Does this HV allow billing above 3,5-fach for a treatment on treatmentDate?
// Returns { ok, reason, signedOn } with reason "missing" | "unsigned" | "signed_after" | "exceeds".
export function checkHvForInvoice(hv, treatmentDate, invoiceItems) {
  if (!hv || !hv._hvOnly || hv._kvOnly) return { ok: false, reason: "missing" };
  const signedOn = hvSignedDate(hv);
  if (!signedOn) return { ok: false, reason: "unsigned" };
  if (treatmentDate && signedOn > treatmentDate) return { ok: false, reason: "signed_after", signedOn };
  // The invoice must not bill a higher rate than agreed for the same GOÄ-Ziffer
  if (exceedsAgreedRates(hv, invoiceItems)) return { ok: false, reason: "exceeds", signedOn };
  return { ok: true, signedOn };
}

// Does the invoice bill a rate above 3,5-fach that is higher than the one agreed for the same GOÄ-Ziffer?
export function exceedsAgreedRates(hv, invoiceItems) {
  const agreed = new Map(((hv && hv.lineItems) || []).filter((it) => it.steigerung != null).map((it) => [it.goaCode, it.steigerung]));
  return (invoiceItems || []).some((it) => it.steigerung != null && it.steigerung > HV_THRESHOLD
    && (!agreed.has(it.goaCode) || it.steigerung > agreed.get(it.goaCode) + 0.005));
}

// ── Zuschläge of the HV in the Schnellrechnung ──
// An HV with a Zuschlag (GOÄ Abschnitt B, A to D) takes that fixed amount off the total before
// the Steigerungssätze are worked out. A Rechnung for the same total without the Zuschlag would
// need higher rates than agreed, so the Schnellrechnung takes the HV's Zuschläge over.

// Codes of the Zuschläge agreed in the HV
export function hvZuschlaege(hv) {
  if (!hv) return [];
  if (Array.isArray(hv.selectedZuschlaege) && hv.selectedZuschlaege.length) return [...new Set(hv.selectedZuschlaege)];
  return [...new Set((hv.lineItems || []).filter((it) => it.isZuschlag && it.goaCode).map((it) => it.goaCode))];
}

// Saturday or Sunday (YYYY-MM-DD). Feiertage differ by Bundesland and are not known here.
export function isWeekendDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return false;
  const day = new Date(iso.slice(0, 10) + "T12:00:00").getDay();
  return day === 0 || day === 6;
}

// What the Schnellrechnung starts with: every Zuschlag of the HV, Zuschlag D (Sa, So & Feiertage)
// only when the Behandlung is on a Saturday or Sunday. On another day the doctor ticks it for a Feiertag.
export function defaultZuschlaegeFromHv(hv, treatmentDate) {
  return hvZuschlaege(hv).filter((code) => code !== "D" || isWeekendDate(treatmentDate) || hvConfirmsFeiertag(hv, treatmentDate));
}

// The HV form asks for a confirmation when Zuschlag D is chosen for a day that is not a Saturday
// or Sunday. It holds for the day the HV names as the day of the Behandlung.
export const hvConfirmsFeiertag = (hv, treatmentDate) =>
  !!(hv && hv.zuschlagDFeiertag && treatmentDate && hv.invoiceMeta?.datum === treatmentDate);

// Zuschlag D on a known day that is not a Saturday or Sunday: only for a Feiertag, which the doctor confirms
export const zuschlagDNeedsFeiertag = (selectedZuschlaege, treatmentDate) =>
  (selectedZuschlaege || []).includes("D") && !!treatmentDate && !isWeekendDate(treatmentDate);

// Highest Gesamtbetrag (cent precision) that stays within the rates agreed in the HV.
// `preferred` is tried first: the total minus the Zuschläge left out lands on the agreed rates exactly.
export function maxGesamtAgreed(itemsFor, upperBound, hv, preferred) {
  const ok = (g) => g > 0 && !exceedsAgreedRates(hv, itemsFor(g));
  if (preferred > 0 && preferred <= upperBound && ok(preferred)) return preferred;
  let lo = 0, hi = Math.max(0, upperBound);
  if (ok(hi)) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  let best = Math.floor(lo * 100) / 100;
  for (let i = 0; i < 20 && best > 0 && !ok(best); i++) best = Math.round((best - 0.01) * 100) / 100;
  return best;
}

// § 12 Abs. 3 GOÄ: above 2,3-fach the Rechnung needs a Begründung. Rates agreed in a valid HV
// only need one if the patient asks for it, so there the app does not ask.
export const BEGRUENDUNG_THRESHOLD = 2.3;
export function hvAgreesRates(hv, treatmentDate, invoiceItems) {
  if (!checkHvForInvoice(hv, treatmentDate, invoiceItems).ok) return false;
  return (invoiceItems || []).every((it) => !(it.steigerung > BEGRUENDUNG_THRESHOLD)
    || (hv.lineItems || []).some((a) => a.goaCode === it.goaCode && a.steigerung != null && it.steigerung <= a.steigerung + 0.005));
}

export function hvProblemText(check, treatmentDate) {
  const fmt = (d) => (d ? d.split("-").reverse().join(".") : "");
  switch (check.reason) {
    case "missing": return "Über 3,5-fach ist nur mit einer Honorarvereinbarung möglich, die vor der Behandlung schriftlich geschlossen wurde (§ 2 Abs. 2 GOÄ). Erstelle die Rechnung aus der unterschriebenen HV oder senke den Gesamtbetrag.";
    case "unsigned": return "Die verknüpfte Honorarvereinbarung ist noch nicht von Patient:in und Ärzt:in unterschrieben. Ohne Unterschriften vor der Behandlung ist über 3,5-fach nicht abrechenbar.";
    case "signed_after": return `Die Honorarvereinbarung wurde am ${fmt(check.signedOn)} unterschrieben, die Behandlung war am ${fmt(treatmentDate)}. Sie muss vor der Behandlung unterschrieben sein (§ 2 Abs. 2 GOÄ).`;
    case "exceeds": return "Die Rechnung enthält einen höheren Steigerungssatz als in der Honorarvereinbarung vereinbart. Senke den Gesamtbetrag auf die vereinbarten Sätze.";
    default: return "";
  }
}

// Highest Gesamtbetrag (in cents precision) whose rates stay at or below the threshold.
// itemsFor(gesamt) returns the line items the form would build for that total.
export function maxGesamtWithin(itemsFor, upperBound, limit = HV_THRESHOLD) {
  let lo = 0, hi = Math.max(0, upperBound);
  if (maxSteigerung(itemsFor(hi)) <= limit) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (maxSteigerung(itemsFor(mid)) <= limit) lo = mid; else hi = mid;
  }
  let best = Math.floor(lo * 100) / 100;
  // Cent rounding can nudge GOÄ 267 (which absorbs the rest) over the limit: step down until it holds
  for (let i = 0; i < 20 && best > 0 && maxSteigerung(itemsFor(best)) > limit; i++) best = Math.round((best - 0.01) * 100) / 100;
  return best;
}

// ── Bewusster Verzicht (for users who only create invoices in EPHIA) ──
// Shown as a checkbox when a Rechnung above 3,5-fach has no valid HV in the app.
// Confirming is recorded server-side (hv_waivers, no patient data) before saving.
// Changing the text means bumping HV_WAIVER_VERSION.
export const HV_WAIVER_VERSION = 1;
export const HV_WAIVER_TEXT =
  "Mir ist bekannt, dass ein Steigerungssatz über 3,5 nach § 2 Abs. 2 GOÄ nur zulässig ist, wenn vor der Behandlung eine schriftliche Honorarvereinbarung mit der behandelten Person geschlossen wurde. Ich erstelle diese Rechnung bewusst ohne eine in EPHIA hinterlegte Honorarvereinbarung und trage selbst die Verantwortung dafür, dass die Voraussetzungen erfüllt sind.";

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

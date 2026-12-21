import { evalAmount, parseDE } from "./helpers";
import { praeparatTotals } from "./praeparate";

// Amount the patient has to pay, printed with the "Hinweis für Patient:in".
// Either typed (treatmentDoc.patientBetrag) or, with patientBetragModus "einheit", price per
// unit (praeparate[].preisProEinheit) times documented units. The latter is never stored as
// a sum, so it follows every change to the points or the Menge.

const amountStr = (v, maxDigits = 2) => {
  const [int, frac = ""] = v.toFixed(maxDigits).split(".");
  return `${int},${frac.replace(/0+$/, "").padEnd(2, "0")}`;
};
const numStr = (v) => String(Math.round(v * 100) / 100).replace(".", ",");

/** Per Präparat with units and a price: { name, einheit, units, preis, summe }. */
export function patientBetragPosten(td) {
  if (!td || td.patientBetragModus !== "einheit") return [];
  return praeparatTotals(td)
    .map((t) => {
      const units = t.count > 0 ? t.units : evalAmount(t.amount);
      const preis = parseDE(t.preisProEinheit);
      return { name: t.name, einheit: t.einheit, units, preis, summe: Math.round((units * preis + Number.EPSILON) * 100) / 100 };
    })
    .filter((p) => p.units > 0 && p.preis > 0);
}

/** The amount as a German string ("100,00" or as typed), "" when there is none. */
export function patientBetragStr(td) {
  if (!td) return "";
  if (td.patientBetragModus !== "einheit") return (td.patientBetrag || "").trim();
  const posten = patientBetragPosten(td);
  return posten.length > 0 ? amountStr(posten.reduce((s, p) => s + p.summe, 0)) : "";
}

/** "40 SE × 2,50 €", with several Präparate "Bocouture 40 SE × 2,50 € + …"; "" for a typed amount. */
export function patientBetragRechenweg(td) {
  const posten = patientBetragPosten(td);
  return posten
    .map((p) => `${posten.length > 1 && p.name ? `${p.name} ` : ""}${numStr(p.units)} ${p.einheit} × ${amountStr(p.preis, 4)} €`)
    .join(" + ");
}

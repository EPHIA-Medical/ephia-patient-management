import React from "react";
import { fmtBetrag } from "../../utils/helpers";
import { storedPreisStr } from "../../utils/praeparate";
import { patientBetragStr, patientBetragRechenweg } from "../../utils/patientBetrag";

// Amount under "Hinweis für Patient:in": a fixed sum, or a price per unit that is multiplied
// with the documented units. `td` needs markers, praeparate, patientBetrag, patientBetragModus.
export default function PatientBetragField({ td, savedPraeparate, inputCls, onChange }) {
  const proEinheit = td.patientBetragModus === "einheit";
  const list = td.praeparate;
  const setPreis = (idx, v) => onChange({ praeparate: list.map((p, i) => (i === idx ? { ...p, preisProEinheit: v } : p)) });
  const setModus = (einheit) => {
    if (einheit === proEinheit) return;
    onChange({
      patientBetragModus: einheit ? "einheit" : "",
      // Start with the Einkaufspreis saved in the Praxis settings
      ...(einheit ? { praeparate: list.map((p) => ({ ...p, preisProEinheit: p.preisProEinheit || storedPreisStr(savedPraeparate, p.name, p.einheit) })) } : {}),
    });
  };
  const summe = proEinheit ? patientBetragStr(td) : "";
  const tab = (on, label, val) => (
    <button type="button" aria-pressed={on} onClick={() => setModus(val)}
      className={`px-2.5 py-1 text-xs rounded font-medium transition ${on ? "bg-white text-gray-800 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>{label}</button>
  );
  const euroInput = (value, onValue, label, suffix, cls) => (
    <div className={`relative ${cls}`}>
      <input type="text" inputMode="decimal" aria-label={label} className={inputCls + (suffix.length > 1 ? " w-full pr-16" : " w-full pr-7")} placeholder={suffix.length > 1 ? "2,50" : "Betrag, z.B. 45,00"} value={value} onChange={(e) => onValue(e.target.value)} />
      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-gray-400 pointer-events-none">{suffix}</span>
    </div>
  );
  return (
    <div className="space-y-1.5">
      <div className="inline-flex rounded-md bg-gray-100 p-0.5" role="group" aria-label="Art des Betrags">
        {tab(!proEinheit, "Fester Betrag", false)}
        {tab(proEinheit, "Preis pro Einheit", true)}
      </div>
      {!proEinheit
        ? euroInput(td.patientBetrag || "", (v) => onChange({ patientBetrag: v }), "Zu zahlender Betrag", "€", "w-40")
        : (
          <>
            {list.map((p, i) => (
              <div key={i} className="flex items-center gap-2 flex-wrap">
                {euroInput(p.preisProEinheit || "", (v) => setPreis(i, v), `Preis pro ${p.einheit}${p.name ? ` ${p.name}` : ""}`, `€ / ${p.einheit}`, "w-36")}
                {list.length > 1 && <span className="text-xs text-gray-500">{p.name || "Präparat"}</span>}
              </div>
            ))}
            <p className="text-sm text-gray-700">
              {summe
                ? <>{patientBetragRechenweg(td)} = <span className="font-semibold">{fmtBetrag(summe)} €</span></>
                : <span className="text-gray-400">Der Betrag erscheint, sobald Preis und Menge eingetragen sind.</span>}
            </p>
            <p className="text-[11px] text-gray-500">Der Betrag passt sich an, wenn sich die dokumentierte Menge ändert. Für Materialkosten gilt der tatsächliche Einkaufspreis (§ 10 GOÄ).</p>
          </>
        )}
    </div>
  );
}

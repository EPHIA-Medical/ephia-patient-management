import React from "react";
import { fmtDate, fmt } from "../../utils/helpers";

// ═══════════════════ Kostenvoranschlag Preview ═══════════════════
//
// All expected costs of a treatment, including the Präparat. Separate from the
// Honorarvereinbarung, which may only hold what § 2 Abs. 2 GOÄ lists.

const praeparatText = (it) => {
  const name = it.praeparatName || it.description;
  if (it.einheit === "Spritze") return `${it.description} (Präparat, ${fmt(it.unitPrice || 0)} €/Spritze)`;
  if (it.ganzeAmpulle) return `1 Ampulle ${name} (Präparat)`;
  return `${String(it.quantity ?? "").replace(".", ",")} ${it.einheit || "ml"} ${name} (Präparat, ${fmt(it.unitPrice || 0)} €/${it.einheit || "ml"})`;
};

export default function KostenvoranschlagPreview({ practice, patient: rawPatient, invoiceMeta, lineItems, withHv = false }) {
  const patient = rawPatient || {};
  const items = lineItems || [];
  const hasPraeparat = items.some((it) => it.isPraeparat);
  const netto = items.reduce((s, it) => s + it.betrag, 0);
  const isKlein = !!practice.kleinunternehmer;
  const isMedical = !!(invoiceMeta && invoiceMeta.diagnose);
  const noMwst = isKlein || isMedical;
  const mwst = noMwst ? 0 : Math.round(netto * 0.19 * 100) / 100;
  const gesamt = Math.round((netto + mwst) * 100) / 100;

  const cell = { padding: "5px 6px", borderBottom: "0.5px solid #e5e5e5", wordWrap: "break-word" };
  const head = { padding: "5px 6px", fontWeight: "600", borderBottom: "1.5px solid #222", textAlign: "left" };
  const right = { textAlign: "right" }, first = { paddingLeft: 0 }, last = { paddingRight: 0, textAlign: "right" };
  const sumRow = (label, value, style) => (
    <tr style={style}>
      <td colSpan={3} style={{ padding: "5px 6px", textAlign: "right" }}>{label}</td>
      <td style={{ padding: "5px 0 5px 6px", textAlign: "right" }}>{fmt(value)}</td>
    </tr>
  );

  return (
    <div id="kv-preview" style={{ fontFamily: "'Segoe UI', Arial, sans-serif", fontSize: "11px", lineHeight: "1.55", color: "#1a1a1a", padding: "40px 44px", width: "210mm", minHeight: "297mm", margin: "0 auto", background: "white", position: "relative", boxSizing: "border-box", overflow: "hidden" }}>
      {practice.logo && !practice.logoReplacesName && (
        <img src={practice.logo} alt="Logo" style={{ position: "absolute", top: "40px", right: "44px", maxHeight: "60px", maxWidth: "160px", objectFit: "contain" }} />
      )}
      {practice.logo && practice.logoReplacesName ? (
        <img src={practice.logo} alt="Logo" style={{ maxHeight: "60px", maxWidth: "200px", objectFit: "contain", display: "block", marginBottom: "8px" }} />
      ) : (
        <div style={{ fontSize: "16px", fontWeight: "700", color: "#222", marginBottom: "4px" }}>{practice.name || ""}</div>
      )}
      <div style={{ color: "#444", marginBottom: "28px" }}>
        {[practice.address1, practice.address2, practice.address3].filter(Boolean).map((a) => <div key={a}>{a}</div>)}
      </div>

      <div style={{ marginBottom: "28px" }}>
        <div>{[patient.vorname, patient.nachname].filter(Boolean).join(" ") || patient.name || ""}</div>
        {[patient.address1, patient.address2, patient.country !== "Deutschland" ? patient.country : ""].filter(Boolean).map((a) => <div key={a}>{a}</div>)}
      </div>

      <div style={{ fontSize: "15px", fontWeight: "700", color: "#222", marginBottom: "4px" }}>Kostenvoranschlag</div>
      <div style={{ color: "#444", marginBottom: "20px" }}>Datum: {invoiceMeta?.datum ? fmtDate(invoiceMeta.datum) : ""}</div>

      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "16px", fontSize: "11px", tableLayout: "fixed" }}>
        <colgroup><col style={{ width: "12%" }} /><col style={{ width: "54%" }} /><col style={{ width: "18%" }} /><col style={{ width: "16%" }} /></colgroup>
        <thead>
          <tr>
            <th style={{ ...head, ...first }}>GOÄ-Ziffer</th>
            <th style={head}>Leistung</th>
            <th style={{ ...head, ...right }}>Steigerungssatz</th>
            <th style={{ ...head, ...last }}>Betrag (€)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td style={{ ...cell, ...first }}>{it.goaCode || "—"}</td>
              <td style={cell}>{it.isPraeparat ? praeparatText(it) : it.description}</td>
              <td style={{ ...cell, ...right }}>{it.steigerung != null ? it.steigerung.toFixed(2).replace(".", ",") : ""}</td>
              <td style={{ ...cell, ...last }}>{fmt(it.betrag)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {!noMwst && sumRow("Zwischensumme", netto, { borderTop: "1.5px solid #222" })}
          {!noMwst && sumRow("Zzgl. 19% MwSt.", mwst)}
          {sumRow("Voraussichtlicher Gesamtbetrag", gesamt, { fontWeight: "700", ...(noMwst ? { borderTop: "1.5px solid #222" } : {}) })}
        </tfoot>
      </table>

      <div style={{ fontSize: "10px", color: "#444" }}>
        {isKlein && <div style={{ marginBottom: "6px" }}>Gemäß §19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).</div>}
        {isMedical && !isKlein && <div style={{ marginBottom: "6px" }}>Umsatzsteuerbefreit gemäß §4 Nr. 14a UStG (Heilbehandlung im Bereich der Humanmedizin).</div>}
        <div style={{ marginBottom: "6px" }}>
          Dieser Kostenvoranschlag nennt die voraussichtlichen Kosten der geplanten Behandlung.
          {hasPraeparat ? " Die Kosten für das Präparat können je nach Behandlungsverlauf davon abweichen." : ""} Maßgeblich ist die Rechnung nach der Behandlung.
        </div>
        {withHv && <div>Über die ärztlichen Leistungen wird vor der Behandlung eine gesonderte Honorarvereinbarung geschlossen.</div>}
      </div>
    </div>
  );
}

import React, { useMemo, useState } from "react";
import { ListCard, ListTitle, ListEmpty } from "../ui/ListCard";
import Select from "../ui/Select";
import { fmt, todayLocal } from "../../utils/helpers";
import { countedTreatments, countedInvoices, yearsOf, perMonth, perPraeparat } from "../../utils/statistik";

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const BAR = "#3b82f6";
const PLOT_H = 200;

// Round axis maximum with whole steps (1, 2, 5, 10 …)
function axisFor(max) {
  const raw = Math.max(max, 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw));
  const n = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}

function MonthChart({ values, format, label }) {
  const [hover, setHover] = useState(null);
  const ticks = axisFor(Math.max(...values));
  const top = ticks[ticks.length - 1];
  return (
    <div className="flex gap-2">
      <div className="relative w-12 flex-shrink-0 text-right text-[11px] text-gray-500" style={{ height: PLOT_H, fontVariantNumeric: "tabular-nums" }} aria-hidden="true">
        {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{t.toLocaleString("de-DE")}</span>)}
      </div>
      <div className="flex-1 min-w-0">
        <div className="relative" style={{ height: PLOT_H }}>
          {ticks.map((t) => <div key={t} className="absolute inset-x-0 h-px" style={{ bottom: `${(t / top) * 100}%`, background: t === 0 ? "#cbd5e1" : "#eef1f5" }} />)}
          <div className="absolute inset-0 flex" role="list" aria-label={label}>
            {values.map((v, i) => (
              <div key={i} role="listitem" tabIndex={0} aria-label={`${MONTHS[i]}: ${format(v)}`}
                className={`relative flex-1 flex items-end justify-center outline-none ${hover === i ? "bg-gray-500/5" : ""}`}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                {v > 0 && <div style={{ width: "60%", maxWidth: 24, height: `${(v / top) * 100}%`, background: BAR, borderRadius: "4px 4px 0 0" }} />}
                {hover === i && (
                  <div className={`absolute z-10 px-2.5 py-1.5 rounded bg-gray-800 text-white text-xs whitespace-nowrap pointer-events-none ${i < 2 ? "left-0" : i > 9 ? "right-0" : "left-1/2 -translate-x-1/2"}`}
                    style={{ bottom: `min(calc(${(v / top) * 100}% + 6px), ${PLOT_H - 34}px)` }}>
                    <span className="font-semibold">{format(v)}</span> <span className="text-gray-300">{MONTHS[i]}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="flex mt-1.5 text-[11px] text-gray-500" aria-hidden="true">
          {MONTHS.map((m) => <span key={m} className="flex-1 text-center"><span className="sm:hidden">{m[0]}</span><span className="hidden sm:inline">{m.slice(0, 3)}</span></span>)}
        </div>
      </div>
    </div>
  );
}

export default function StatisticsPage({ invoices, kleinunternehmer }) {
  const [metric, setMetric] = useState("anzahl"); // "anzahl" | "umsatz"
  const treatments = useMemo(() => countedTreatments(invoices), [invoices]);
  const rechnungen = useMemo(() => countedInvoices(invoices, kleinunternehmer), [invoices, kleinunternehmer]);
  const thisYear = todayLocal().slice(0, 4);
  const years = [...new Set([thisYear, ...yearsOf(treatments, rechnungen)])].sort().reverse();
  const [year, setYear] = useState(thisYear);

  const isCount = metric === "anzahl";
  const euro = (v) => `${fmt(v)} €`;
  const count = (v) => `${v.toLocaleString("de-DE")} ${v === 1 ? "Behandlung" : "Behandlungen"}`;
  const inYear = (list) => list.filter((x) => x.datum.startsWith(`${year}-`));
  const yearTreatments = inYear(treatments);
  const yearRechnungen = inYear(rechnungen);
  const months = isCount ? perMonth(treatments, year) : perMonth(rechnungen, year, (r) => r.betrag);
  const total = isCount ? yearTreatments.length : yearRechnungen.reduce((s, r) => s + r.betrag, 0);
  const paid = yearRechnungen.filter((r) => r.bezahlt).reduce((s, r) => s + r.betrag, 0);
  const patientCount = new Set(yearTreatments.map((t) => t.patient)).size;
  const praeparate = perPraeparat(yearTreatments);
  const maxPraep = praeparate[0]?.count || 1;

  const tab = (key, text) => (
    <button type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}
      className={`px-3 py-1.5 text-xs font-medium rounded transition ${metric === key ? "bg-white text-gray-800 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>{text}</button>
  );
  const tile = (label, value) => (
    <div>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-2xl font-semibold text-gray-800 mt-0.5">{value}</div>
    </div>
  );

  return (
    <ListCard
      left={<ListTitle>Statistik</ListTitle>}
      actions={<>
        <div className="inline-flex rounded-md bg-gray-100 p-0.5" role="group" aria-label="Kennzahl">
          {tab("anzahl", "Behandlungen")}
          {tab("umsatz", "Umsatz")}
        </div>
        <Select aria-label="Jahr" className="border border-[#DFE3EB] rounded px-2.5 py-1.5 text-xs bg-white w-24" value={year} onChange={(e) => setYear(e.target.value)}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
      </>}
    >
      {(isCount ? yearTreatments : yearRechnungen).length === 0 ? (
        <ListEmpty title={isCount ? `Keine dokumentierten Behandlungen in ${year}.` : `Keine Rechnungen in ${year}.`} />
      ) : (
        <div className="px-4 sm:px-6 py-5 space-y-7">
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            {isCount ? <>
              {tile(`Behandlungen ${year}`, total.toLocaleString("de-DE"))}
              {tile("Behandelte Patient:innen", patientCount.toLocaleString("de-DE"))}
            </> : <>
              {tile(`Rechnungssumme ${year}`, euro(total))}
              {tile("Davon bezahlt", euro(paid))}
              {tile("Rechnungen", yearRechnungen.length.toLocaleString("de-DE"))}
            </>}
          </div>

          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-4">{isCount ? "Behandlungen pro Monat" : "Rechnungssumme pro Monat in Euro"}</h3>
            <MonthChart values={months} format={isCount ? count : euro} label={isCount ? `Behandlungen pro Monat ${year}` : `Rechnungssumme pro Monat ${year}`} />
          </section>

          {isCount && (
            <section>
              <h3 className="text-sm font-semibold text-gray-800 mb-3">Nach Präparat</h3>
              <ul className="space-y-2 max-w-xl">
                {praeparate.map((p) => (
                  <li key={p.name} className="grid items-center gap-3 text-sm text-gray-700" style={{ gridTemplateColumns: "minmax(90px, 160px) minmax(0, 1fr)" }}>
                    <span className="break-words">{p.name}</span>
                    <span className="flex items-center gap-2">
                      <span style={{ width: `calc(${(p.count / maxPraep) * 100}% - 40px)`, minWidth: 4, height: 14, background: BAR, borderRadius: "0 4px 4px 0" }} />
                      <span className="text-xs text-gray-600">{p.count.toLocaleString("de-DE")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <details className="text-sm">
            <summary className="cursor-pointer text-blue-600 hover:text-blue-700 text-xs font-medium">Als Tabelle anzeigen</summary>
            <table className="mt-3 text-sm text-gray-700" style={{ fontVariantNumeric: "tabular-nums" }}>
              <tbody>
                {MONTHS.map((m, i) => (
                  <tr key={m} className="border-b border-gray-50"><td className="py-1 pr-10">{m}</td><td className="py-1 text-right">{isCount ? months[i].toLocaleString("de-DE") : euro(months[i])}</td></tr>
                ))}
              </tbody>
            </table>
          </details>

          <p className="text-xs text-gray-500 max-w-2xl">
            {isCount
              ? "Gezählt wird jede Behandlung mit Behandlungsdoku oder Rechnung, pro Termin einmal. Reine Beratungen und Termine ohne diese Dokumente zählen nicht. Eine Behandlung mit mehreren Präparaten erscheint bei jedem davon."
              : "Summe aller Rechnungen nach Rechnungsdatum, inklusive MwSt., auch noch nicht bezahlte. Verkaufte Gutscheine sind nicht enthalten."}
          </p>
        </div>
      )}
    </ListCard>
  );
}

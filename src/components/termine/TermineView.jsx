import React from "react";
import { fmtDate, todayLocal } from "../../utils/helpers";
import { upcomingTermine } from "../../utils/nextTermin";
import { ListCard, ListTitle, ListSearch, ListEmpty, thStaticCls, theadRowCls, rowCls, tdCls } from "../ui/ListCard";

// ═══════════════════ Termine ═══════════════════
// Who comes next: every planned Behandlung and course day from today on, grouped by day.

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function TermineView({ patients, behandlungen, onOpenTermin }) {
  const [search, setSearch] = React.useState("");
  const today = todayLocal();
  const tomorrow = addDays(today, 1);

  const nameOf = new Map(patients.map((p) => {
    const d = typeof p.data === "object" && p.data !== null ? p.data : {};
    return [p.id, { vorname: d.vorname || "", nachname: d.nachname || "" }];
  }));
  const all = upcomingTermine(patients, behandlungen, today).filter((t) => nameOf.has(t.patientId));
  const s = search.trim().toLowerCase();
  const list = s
    ? all.filter((t) => {
        const n = nameOf.get(t.patientId);
        return n.vorname.toLowerCase().includes(s) || n.nachname.toLowerCase().includes(s) || t.titel.toLowerCase().includes(s) || fmtDate(t.datum).includes(s);
      })
    : all;

  const days = [];
  for (const t of list) {
    const last = days[days.length - 1];
    if (last && last.datum === t.datum) last.items.push(t);
    else days.push({ datum: t.datum, items: [t] });
  }
  const dayLabel = (iso) => {
    const weekday = new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long" });
    const prefix = iso === today ? "Heute" : iso === tomorrow ? "Morgen" : weekday;
    return `${prefix}, ${fmtDate(iso)}`;
  };

  return (
    <ListCard
      left={<ListTitle>Termine</ListTitle>}
      actions={all.length > 0 ? <ListSearch value={search} onChange={setSearch} /> : null}
    >
      {all.length === 0 ? (
        <ListEmpty title="Keine anstehenden Termine." hint="Lege bei einer Patient:in eine Behandlung mit Datum an, dann erscheint sie hier." />
      ) : list.length === 0 ? (
        <ListEmpty title="Keine Treffer." />
      ) : (
        <div className="overflow-x-auto">
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr className={theadRowCls}>
                <th className={thStaticCls} style={{ width: "6rem" }}>Uhrzeit</th>
                <th className={thStaticCls}>Patient:in</th>
                <th className={thStaticCls}>Behandlung</th>
              </tr>
            </thead>
            {days.map((day) => (
              <tbody key={day.datum}>
                <tr className="bg-gray-50/60 border-b border-gray-100">
                  <td colSpan={3} className="px-3 py-2">
                    <span className={`text-xs font-semibold ${day.datum === today ? "text-gray-800" : "text-gray-500"}`}>{dayLabel(day.datum)}</span>
                    <span className="ml-2 text-xs text-gray-400">{day.items.length === 1 ? "1 Termin" : `${day.items.length} Termine`}</span>
                  </td>
                </tr>
                {day.items.map((t) => {
                  const n = nameOf.get(t.patientId);
                  return (
                    <tr key={t.key} className={rowCls} onClick={() => onOpenTermin(t)}>
                      <td className={tdCls}><span className="text-sm text-gray-700 whitespace-nowrap">{t.zeit || "–"}</span></td>
                      <td className={tdCls}><span className="text-sm font-medium text-gray-700">{[n.vorname, n.nachname].filter(Boolean).join(" ") || "Ohne Namen"}</span></td>
                      <td className={tdCls}>
                        <span className="text-sm text-gray-500">{t.titel || "–"}</span>
                        {t.kurs && <span className="ml-2 text-[11px] text-gray-500 bg-gray-100 rounded px-1.5 py-0.5 whitespace-nowrap" title={t.ort || undefined}>EPHIA-Kurs</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </ListCard>
  );
}

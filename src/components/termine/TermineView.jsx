import React from "react";
import { fmtDate, todayLocal } from "../../utils/helpers";
import { upcomingTermine } from "../../utils/nextTermin";
import NeuerTerminDialog from "./NeuerTerminDialog";
import { ListCard, ListTitle, ListSearch, ListEmpty, PrimaryButton, thStaticCls, theadRowCls, rowCls, tdCls } from "../ui/ListCard";

// ═══════════════════ Termine ═══════════════════
// Every Behandlung and course day, grouped by day: what is coming first (earliest on top),
// then what is past (latest on top). "Heute" and "Anstehend" narrow it with one click.

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function TermineView({ patients, behandlungen, onOpenTermin, onCreateTermin, onNewPatient, newPatientId, patientFormOpen, onStartKursmodus }) {
  const [creating, setCreating] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState("alle"); // "alle" | "heute" | "anstehend"
  const today = todayLocal();
  const tomorrow = addDays(today, 1);

  const nameOf = new Map(patients.map((p) => {
    const d = typeof p.data === "object" && p.data !== null ? p.data : {};
    return [p.id, { vorname: d.vorname || "", nachname: d.nachname || "" }];
  }));
  const all = upcomingTermine(patients, behandlungen).filter((t) => nameOf.has(t.patientId));
  const inFilter = filter === "heute" ? all.filter((t) => t.datum === today) : filter === "anstehend" ? all.filter((t) => t.datum >= today) : all;
  const s = search.trim().toLowerCase();
  const list = s
    ? inFilter.filter((t) => {
        const n = nameOf.get(t.patientId);
        return n.vorname.toLowerCase().includes(s) || n.nachname.toLowerCase().includes(s) || t.titel.toLowerCase().includes(s) || fmtDate(t.datum).includes(s);
      })
    : inFilter;

  const groupByDay = (items) => {
    const out = [];
    for (const t of items) {
      const last = out[out.length - 1];
      if (last && last.datum === t.datum) last.items.push(t);
      else out.push({ datum: t.datum, items: [t] });
    }
    return out;
  };
  const upcomingDays = groupByDay(list.filter((t) => t.datum >= today));
  const pastDays = groupByDay(list.filter((t) => t.datum < today)).reverse();
  const days = [...upcomingDays, ...pastDays];
  const todayCount = all.filter((t) => t.datum === today).length;
  const chip = (id, label) => (
    <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(filter === id && id !== "alle" ? "alle" : id)}
      className={`px-2.5 py-1 text-xs rounded-full font-medium border transition whitespace-nowrap ${filter === id ? "bg-gray-800 text-white border-gray-800" : "text-gray-500 border-[#DFE3EB] hover:bg-gray-50"}`}>{label}</button>
  );
  const dayLabel = (iso) => {
    const weekday = new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long" });
    const prefix = iso === today ? "Heute" : iso === tomorrow ? "Morgen" : weekday;
    return `${prefix}, ${fmtDate(iso)}`;
  };

  return (
    <>
    {creating && <NeuerTerminDialog patients={patients} onCreate={onCreateTermin} onClose={() => setCreating(false)} onNewPatient={onNewPatient} newPatientId={newPatientId} paused={patientFormOpen} />}
    <ListCard
      left={<>
        <ListTitle>Termine</ListTitle>
        {all.length > 0 && <div className="flex items-center gap-1.5 ml-3">
          {chip("alle", "Alle")}
          {chip("heute", todayCount > 0 ? `Heute (${todayCount})` : "Heute")}
          {chip("anstehend", "Anstehend")}
        </div>}
      </>}
      actions={<>
        {onStartKursmodus && <button type="button" onClick={onStartKursmodus} className="px-3 py-1.5 text-xs font-medium rounded border border-[#DFE3EB] text-gray-600 hover:bg-gray-50 whitespace-nowrap" title="Nur heutige Termine und Aufklärung, bis die Praxis-PIN eingegeben wird">Kursmodus</button>}
        {onCreateTermin && <PrimaryButton onClick={() => setCreating(true)}>Neuer Termin</PrimaryButton>}
        {all.length > 0 && <ListSearch value={search} onChange={setSearch} />}
      </>}
    >
      {all.length === 0 ? (
        <ListEmpty title="Noch keine Termine." hint="Lege über „Neuer Termin“ den ersten Termin an." />
      ) : list.length === 0 ? (
        <ListEmpty title={s ? "Keine Treffer." : filter === "heute" ? "Heute stehen keine Termine an." : "Keine anstehenden Termine."} />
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
                {/* What is past runs backwards, so it gets its own heading; without one, December after March reads as unsorted */}
                {pastDays.length > 0 && upcomingDays.length > 0 && day === pastDays[0] && (
                  <tr className="border-b border-gray-100">
                    <td colSpan={3} className="px-3 pt-6 pb-2 text-xs font-bold text-gray-800 uppercase tracking-wide">Vergangene Termine</td>
                  </tr>
                )}
                <tr className="bg-gray-50/60 border-b border-gray-100">
                  <td colSpan={3} className="px-3 py-2">
                    <span className={`text-xs font-semibold ${day.datum === today ? "text-gray-800" : day.datum < today ? "text-gray-400" : "text-gray-500"}`}>{dayLabel(day.datum)}</span>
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
    </>
  );
}

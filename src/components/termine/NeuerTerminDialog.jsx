import React from "react";
import { todayLocal } from "../../utils/helpers";
import Spinner from "../ui/Spinner";

// ═══════════════════ Neuer Termin ═══════════════════
// A Termin is a planned Behandlung of one patient: pick the patient, then date, time and
// what is planned. Saved through the same handler the patient page uses.
// "Neue:n Patient:in anlegen" opens the app's patient form on top; the patient created there
// comes back as `newPatientId` and is selected. `paused` is true while that form is open.

const inputCls = "w-full border border-[#DFE3EB] rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-blue-400";
const labelCls = "block text-xs font-medium text-gray-500 mb-1";

export default function NeuerTerminDialog({ patients, onCreate, onClose, onNewPatient, newPatientId, paused = false }) {
  const [query, setQuery] = React.useState("");
  const [patientId, setPatientId] = React.useState(null);
  const [datum, setDatum] = React.useState(todayLocal());
  const [zeit, setZeit] = React.useState("");
  const [titel, setTitel] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !saving && !paused) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, paused, onClose]);

  // Select the patient created through the form, but not one created before this dialog opened
  const idAtOpen = React.useRef(newPatientId);
  React.useEffect(() => {
    if (!newPatientId || newPatientId === idAtOpen.current) return;
    if (patients.some((p) => p.id === newPatientId)) { setPatientId(newPatientId); setQuery(""); }
  }, [newPatientId, patients]);

  const people = React.useMemo(() => patients.map((p) => {
    const d = typeof p.data === "object" && p.data !== null ? p.data : {};
    const name = [d.vorname, d.nachname].filter(Boolean).join(" ") || "Ohne Namen";
    return { id: p.id, name, sort: `${d.nachname || ""} ${d.vorname || ""}`.trim().toLowerCase() };
  }).sort((a, b) => a.sort.localeCompare(b.sort, "de")), [patients]);

  const selected = people.find((p) => p.id === patientId) || null;
  const q = query.trim().toLowerCase();
  const matches = q ? people.filter((p) => p.name.toLowerCase().includes(q)) : people;
  const shown = matches.slice(0, 6);

  const save = async () => {
    if (!patientId || !datum || saving) return;
    setSaving(true);
    setError("");
    try {
      await onCreate(patientId, { datum, zeit: zeit || "", titel: titel.trim() });
      onClose();
    } catch (e) {
      setError("Der Termin konnte nicht gespeichert werden. Bitte versuche es noch einmal.");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-30 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving && !paused) onClose(); }}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md" role="dialog" aria-modal="true" aria-label="Neuer Termin">
        <div className="px-5 py-3.5 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-gray-800">Neuer Termin</h2>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <label className={labelCls} htmlFor="termin-patient">Patient:in</label>
            {selected ? (
              <div className="flex items-center justify-between gap-2 border border-[#DFE3EB] rounded-md px-3 py-1.5">
                <span className="text-sm font-medium text-gray-700 truncate">{selected.name}</span>
                <button type="button" className="text-xs text-gray-400 hover:text-gray-600 whitespace-nowrap" onClick={() => { setPatientId(null); setQuery(""); }}>Ändern</button>
              </div>
            ) : (
              <>
                <input id="termin-patient" type="text" autoFocus autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name suchen" className={inputCls} />
                <div className="mt-1 border border-gray-100 rounded-md overflow-hidden">
                  {shown.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-gray-400">Keine Treffer.</p>
                  ) : shown.map((p) => (
                    <button type="button" key={p.id} className="block w-full text-left px-3 py-1.5 text-sm text-gray-700 hover:bg-blue-50 border-b border-gray-50 last:border-b-0 truncate" onClick={() => setPatientId(p.id)}>{p.name}</button>
                  ))}
                  {matches.length > shown.length && <p className="px-3 py-1.5 text-xs text-gray-400">{matches.length - shown.length} weitere, bitte Suche eingrenzen.</p>}
                </div>
                {onNewPatient && (
                  <button type="button" className="mt-2 flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700" onClick={() => onNewPatient(query)}>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                    Neue:n Patient:in anlegen
                  </button>
                )}
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="termin-datum">Datum</label>
              <input id="termin-datum" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="termin-zeit">Uhrzeit</label>
              <input id="termin-zeit" type="time" value={zeit} onChange={(e) => setZeit(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="termin-titel">Behandlung</label>
            <input id="termin-titel" type="text" maxLength={80} value={titel} onChange={(e) => setTitel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} placeholder="z.B. Botulinum Stirn + Glabella" className={inputCls} />
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="px-5 py-3.5 border-t border-gray-100 flex items-center justify-between gap-3">
          <button type="button" className="px-5 py-2 text-sm font-medium whitespace-nowrap rounded-lg border border-[#DFE3EB] text-gray-500 hover:bg-gray-50" onClick={onClose} disabled={saving}>Abbrechen</button>
          <button type="button" className={`px-5 py-2 text-sm font-medium whitespace-nowrap rounded-lg border border-transparent text-white flex items-center gap-2 transition ${!patientId || !datum || saving ? "bg-gray-400 cursor-not-allowed" : "bg-gray-800 hover:bg-gray-700"}`} onClick={save} disabled={!patientId || !datum || saving}>
            {saving && <Spinner className="h-4 w-4 text-white" />}
            {saving ? "Wird gespeichert…" : "Termin anlegen"}
          </button>
        </div>
      </div>
    </div>
  );
}

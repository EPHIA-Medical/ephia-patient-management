import React from "react";
import { fmtDate, todayLocal } from "../../utils/helpers";
import { upcomingTermine } from "../../utils/nextTermin";
import { consentTemplateLabel } from "../consent/consentTemplateStore";

// ═══════════════════ Kursmodus ═══════════════════
// What the Kursbetreuung sees on the device the Ärzt:in unlocked: today's Termine and the
// button that hands the Aufklärungsbogen to the patient. Nothing else of the app is rendered
// while it is on; leaving needs the Praxis-PIN. Like the kiosk lock this is a barrier on the
// screen, not encryption: the device itself is logged in.

export default function KursmodusView({ patients, behandlungen, invoices, templates, onStart, onExit, notice }) {
  const today = todayLocal();
  const [templateId, setTemplateId] = React.useState(templates[0]?.id || "");
  const template = templates.find((t) => t.id === templateId) || templates[0] || null;

  const byId = new Map(patients.map((p) => [p.id, p]));
  const termine = upcomingTermine(patients, behandlungen, today).filter((t) => t.datum === today && byId.has(t.patientId));
  // An Aufklärung counts for the Termin when it hangs on its Behandlung, or was made today for the patient
  const hasConsent = (t) => invoices.some((d) => d._consentForm && !d._deleted
    && ((t.behandlungId && d._behandlungId === t.behandlungId) || ((d._patientDbId || d._patientId) === t.patientId && (d.invoiceMeta?.datum || "") === today)));
  const done = termine.filter(hasConsent).length;

  return (
    <div className="min-h-screen bg-[#F5F8FA]" style={{ fontFamily: "'Inter', 'Segoe UI', sans-serif" }}>
      <div className="bg-white border-b border-[#DFE3EB] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-gray-800">Kursmodus</h1>
          <p className="text-xs text-gray-500">Heute, {fmtDate(today)} &middot; {termine.length === 1 ? "1 Termin" : `${termine.length} Termine`}{termine.length > 0 ? `, ${done} mit Aufklärung` : ""}</p>
        </div>
        <button type="button" className="text-xs px-3 py-1.5 rounded border border-[#DFE3EB] text-gray-500 hover:bg-gray-50 whitespace-nowrap" onClick={onExit}>Kursmodus beenden</button>
      </div>

      <div className="mx-auto max-w-3xl px-3 sm:px-6 py-4 sm:py-6">
        {notice && <p className="mb-3 text-sm text-teal-700 bg-teal-50 rounded-lg px-3 py-2">{notice}</p>}
        {templates.length > 1 && (
          <div className="mb-3 flex items-center gap-2 flex-wrap">
            <label htmlFor="kursmodus-template" className="text-xs font-medium text-gray-500">Aufklärungsbogen</label>
            <select id="kursmodus-template" className="border border-[#DFE3EB] rounded-lg px-3 py-1.5 text-sm bg-white" value={template?.id || ""} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((t) => <option key={t.id} value={t.id}>{consentTemplateLabel(t)}</option>)}
            </select>
          </div>
        )}
        <div className="bg-white rounded-lg border border-[#DFE3EB] overflow-hidden">
          {termine.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-gray-500">Heute stehen keine Termine an.</p>
          ) : termine.map((t) => {
            const d = byId.get(t.patientId).data;
            const data = typeof d === "object" && d !== null ? d : {};
            const consent = hasConsent(t);
            return (
              <div key={t.key} className="px-4 py-3.5 border-b border-gray-100 last:border-b-0 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800">{[data.vorname, data.nachname].filter(Boolean).join(" ") || "Ohne Namen"}</p>
                  <p className="text-xs text-gray-500">{[t.zeit ? `${t.zeit} Uhr` : null, t.titel || null].filter(Boolean).join(" · ") || "Ohne Uhrzeit"}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {consent && <span className="text-xs px-2.5 py-1 rounded-full font-medium bg-green-50 text-green-700 whitespace-nowrap">✓ Aufklärung liegt vor</span>}
                  {template && (
                    <button type="button" onClick={() => onStart(t, template)}
                      className={`px-3 py-2 text-xs font-medium rounded whitespace-nowrap ${consent ? "border border-[#DFE3EB] text-gray-600 hover:bg-gray-50" : "bg-teal-600 text-white hover:bg-teal-700"}`}>
                      {consent ? "Erneut ausfüllen" : "Aufklärung starten"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-gray-400 leading-relaxed">Der Bogen ersetzt nicht das persönliche Aufklärungsgespräch mit der Ärzt:in. Sie unterschreibt ihn danach selbst.</p>
      </div>
    </div>
  );
}

import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import Modal from "../ui/Modal";
import { fmtDate, fmtPhone } from "../../utils/helpers";
import { sanitizeConsentHtml } from "../consent/consentTemplateStore";
import { NACHSORGEBLATT_TYPES, nachsorgeblatt, nachsorgeblattTypes, nachsorgeKontakt, nachsorgeblattPrintHtml } from "../../utils/nachsorgeblatt";

// ═══════════════════ Nachsorgeblatt (preview and print) ═══════════════════
// The sheet for one Behandlung: picked from its Präparate, switchable by hand, printed
// through the browser's print dialog ("Als PDF sichern" there gives the file). The text
// comes from Praxis-Einstellungen → Nachsorgeblatt (utils/nachsorgeblatt.js).

export default function NachsorgeblattDialog({ practice, praeparate, datum, onClose }) {
  const navigate = useNavigate();
  const [types, setTypes] = useState(() => nachsorgeblattTypes(praeparate, practice));
  const toggle = (id) => setTypes((prev) => {
    const next = prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id];
    // never empty, and always in the fixed order
    return next.length ? NACHSORGEBLATT_TYPES.map((t) => t.id).filter((t) => next.includes(t)) : prev;
  });

  const sheets = types.map((t) => {
    const s = nachsorgeblatt(t, practice);
    return { ...s, html: sanitizeConsentHtml(s.html) };
  });
  const kontakt = nachsorgeKontakt(practice, fmtPhone);
  const datumStr = datum ? fmtDate(datum) : "";
  const head = [practice?.name, practice?.address1, practice?.address2].map((s) => (s || "").trim()).filter(Boolean);

  const print = () => {
    const win = window.open("", "_blank", "width=820,height=1100");
    if (!win) return;
    win.document.write(nachsorgeblattPrintHtml({ sheets, practice, datum: datumStr, kontakt }));
    win.document.close();
    setTimeout(() => { win.focus(); win.print(); }, 300);
  };

  return (
    <Modal title="Nachsorgeblatt" onClose={onClose} z="z-50" bodyClassName="bg-[#F5F8FA] px-3 sm:px-6 pt-4 pb-6">
      <style>{`.nsb-body p{margin:0 0 .55rem}.nsb-body ul,.nsb-body ol{margin:0 0 .7rem;padding-left:1.25rem}.nsb-body ul{list-style:disc}.nsb-body ol{list-style:decimal}.nsb-body li{margin-bottom:.2rem}`}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1.5">
          {NACHSORGEBLATT_TYPES.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={types.includes(id)} onClick={() => toggle(id)}
              className={`px-3 py-1.5 text-xs rounded-full font-medium transition ${types.includes(id) ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={print} className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-500 text-white hover:bg-blue-600 transition">
          Drucken oder als PDF sichern
        </button>
      </div>
      <p className="text-xs text-gray-500 mb-4">
        Das Blatt richtet sich nach dem Pr&auml;parat der Behandlung. Den Text kannst Du in den{" "}
        <button type="button" className="text-blue-600 hover:text-blue-700 underline" onClick={() => { onClose(); navigate("/einstellungen/nachsorge"); }}>
          Praxis-Einstellungen unter Nachsorgeblatt
        </button>{" "}
        anpassen.
      </p>
      <div className="space-y-4">
        {sheets.map((s) => (
          <div key={s.type} className="bg-white rounded-lg ring-1 ring-black/5 px-6 py-7 sm:px-10 sm:py-9 text-gray-900">
            {head.length > 0 && (
              <div className="mb-7">
                {head.map((line, i) => <div key={i} className={i === 0 ? "text-sm font-semibold" : "text-xs text-gray-500"}>{line}</div>)}
              </div>
            )}
            <h3 className="text-xl font-bold leading-snug">{s.title}</h3>
            {datumStr && <p className="text-sm text-gray-500 mt-0.5">Behandlung am {datumStr}</p>}
            <div className="nsb-body text-sm leading-relaxed mt-5" dangerouslySetInnerHTML={{ __html: s.html }} />
            <p className="text-xs text-gray-500 mt-6 pt-3 border-t border-gray-200">{kontakt}</p>
          </div>
        ))}
      </div>
    </Modal>
  );
}

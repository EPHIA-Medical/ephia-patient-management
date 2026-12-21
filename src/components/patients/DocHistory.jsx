import React from "react";
import { fmtDate } from "../../utils/helpers";
import { HISTORY_LABELS } from "../../utils/docHistory";
import { getPraeparate, praepLetter } from "../../utils/praeparate";
import { nachsorgeLabels } from "../../utils/nachsorge";
import { ChartFigures } from "../treatment/ChartFigure";
import { MarkerDot } from "../treatment/markerUtils";
import { PhotoGrid, PhotoLightbox, usePhotoSrcs } from "./TreatmentPhotos";

// "Verlauf" of a Behandlungsdoku: when what was changed, with the content from before the
// change (§ 630f Abs. 1 BGB). `rows` = [[time, label]] for events without old content.

const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "");
const VERTRAEGLICHKEIT = { keine: "Keine Auffälligkeiten", haematom: "Hämatom", schwellung: "Schwellung", vasovagal: "Vasovagale Reaktion", sonstiges: "Sonstiges" };

function OldPhotos({ photos, load }) {
  const { srcs, error } = usePhotoSrcs(photos, load);
  const [open, setOpen] = React.useState(null);
  const close = React.useCallback(() => setOpen(null), []);
  return (
    <>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <PhotoGrid photos={photos} srcs={srcs} onOpen={setOpen} size={90} />
      {open && <PhotoLightbox photo={open} src={srcs[open.id]} onClose={close} />}
    </>
  );
}

function OldValue({ field, value, before, loadPhotos }) {
  if (value == null) return <span className="text-gray-400">nicht ausgefüllt</span>;
  switch (field) {
    case "behandlungsDatum": case "kontrollDatum": return fmtDate(value);
    case "abgeschlossenAm": return fmtDT(value);
    case "vertraeglichkeit": return VERTRAEGLICHKEIT[value] || value;
    case "patientBetragModus": return value === "einheit" ? "Preis pro Einheit" : String(value);
    case "nachsorge": return nachsorgeLabels({ nachsorge: value }).join(", ");
    case "nachtraege": return value.map((n) => `${fmtDT(n.at)}: ${n.text}`).join("\n");
    case "praeparate": return getPraeparate({ praeparate: value }).map((p, i) => [
      `${value.length > 1 ? `${praepLetter(i)}: ` : ""}${p.name || "Ohne Namen"}`, p.amount && `${p.amount} ${p.einheit}`, !p.amount && p.einheit, p.charge && `Charge ${p.charge}`,
      p.verfall && `Verfall ${p.verfall}`, p.rekonstitution, p.preisProEinheit && `${p.preisProEinheit} € pro ${p.einheit}`,
    ].filter(Boolean).join(" · ")).join("\n");
    case "markers": return (
      <div className="space-y-2">
        <ChartFigures markers={value} facePhoto={before.facePhoto} size={230} dotSize={18} fontSize={9} praepCount={Math.max(1, ...value.map((m) => (m.p || 0) + 1))} />
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {value.map((m, i) => (m.amount ? <span key={i} className="inline-flex items-center gap-1"><MarkerDot marker={m} idx={i} size={16} fontSize={8} />{m.amount}</span> : null))}
        </div>
      </div>
    );
    case "facePhoto": return <img src={value} alt="Früheres Foto der Zeichnung" className="rounded border border-[#DFE3EB]" style={{ width: 120 }} />;
    case "photos": return <OldPhotos photos={value} load={loadPhotos} />;
    default: return typeof value === "string" ? value : JSON.stringify(value);
  }
}

export default function DocHistory({ rows, history = [], loadPhotos }) {
  const [open, setOpen] = React.useState(null);
  const entries = [
    ...rows.filter(([t]) => t).map(([at, label]) => ({ at, label })),
    ...history.map((h, i) => ({ at: h.at, key: `h${i}`, before: h.before, label: `Geändert: ${Object.keys(h.before).map((k) => HISTORY_LABELS[k] || k).join(", ")}` })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <div className="space-y-1.5 text-xs">
      {entries.map((e, i) => (
        <div key={e.key || `r${i}`}>
          <div className="flex gap-3">
            <span className="text-gray-400 whitespace-nowrap">{fmtDT(e.at)}</span>
            {e.before ? (
              <button type="button" className="text-left text-blue-600 hover:text-blue-700" aria-expanded={open === e.key} onClick={() => setOpen(open === e.key ? null : e.key)}>{e.label}</button>
            ) : <span className="text-gray-700">{e.label}</span>}
          </div>
          {e.before && open === e.key && (
            <div className="mt-1.5 mb-2 rounded-md bg-gray-50 px-3 py-2 space-y-2">
              <p className="text-gray-500">Inhalt vor der Änderung</p>
              {Object.entries(e.before).map(([k, v]) => (
                <div key={k}>
                  <p className="font-medium text-gray-600">{HISTORY_LABELS[k] || k}</p>
                  <div className="text-gray-700 whitespace-pre-wrap break-words"><OldValue field={k} value={v} before={e.before} loadPhotos={loadPhotos} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

import React from "react";
import { fmtDate } from "../../utils/helpers";
import { consentUploadFilename, isTouchDevice, loadConsentUpload, shareOrDownload } from "./consentUpload";

/** An uploaded Aufklärungsbogen: scanned pages as pictures, a PDF in the browser's own viewer. */
export default function ConsentUploadView({ doc, load, onBack }) {
  const [got, setGot] = React.useState(null); // { files, blob, url }
  const [error, setError] = React.useState("");
  const [touch] = React.useState(() => isTouchDevice());
  const up = doc.consentUpload;
  const key = up.files.flatMap((f) => f.parts).join(",");
  React.useEffect(() => {
    let alive = true, url = "";
    setGot(null); setError("");
    if (!load) return undefined;
    loadConsentUpload(doc, load)
      .then((r) => { if (alive) { url = URL.createObjectURL(r.blob); setGot({ ...r, url }); } })
      .catch((e) => { if (alive) setError(e?.message || "Der Bogen konnte nicht geladen werden."); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const btn = "px-3 py-2 rounded-lg border border-[#DFE3EB] bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 transition";
  return (
    <div className="mx-auto" style={{ maxWidth: "210mm" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <p className="text-sm font-medium text-gray-800">{up.title}</p>
          <p className="text-xs text-gray-500">Unterschrieben am {fmtDate(up.signedOn)}, hochgeladen am {fmtDate(up.uploadedAt.slice(0, 10))}</p>
        </div>
        <div className="flex gap-1.5">
          {got && <a className={btn} href={got.url} target="_blank" rel="noopener noreferrer">Öffnen</a>}
          {got && <button type="button" className={btn} onClick={() => shareOrDownload(got.blob, consentUploadFilename(doc))}>{touch ? "Teilen" : "Herunterladen"}</button>}
          {onBack && <button type="button" className={btn} onClick={onBack}>Zurück</button>}
        </div>
      </div>
      {up.findings?.length > 0 && (
        <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mb-4">Eingetragene Angaben: {up.findings.map((f) => f.questionLabel + (f.detailText ? ` (${f.detailText})` : "")).join(", ")}</p>
      )}
      {error ? <p className="text-sm text-red-600 text-center py-12" role="alert">{error}</p>
        : !got ? <p className="text-sm text-gray-500 text-center py-12" role="status">Bogen wird geladen und entschlüsselt …</p>
        : got.files[0].type === "pdf" ? (
          // Phones and tablets show only the first page of an embedded PDF, or nothing
          touch ? <p className="text-sm text-gray-600 text-center bg-white rounded-lg border border-[#DFE3EB] py-12 px-4">{got.files[0].name}<br />Tippe auf „Öffnen“, um das PDF anzusehen.</p>
            : <iframe title={up.title} src={got.url} className="w-full bg-white rounded-lg border border-[#DFE3EB]" style={{ height: "80vh" }} />
        ) : (
          <div className="space-y-4">
            {got.files.map((f, i) => <img key={i} src={f.src} alt={`Seite ${i + 1}`} className="w-full bg-white border border-[#DFE3EB] shadow" />)}
          </div>
        )}
    </div>
  );
}

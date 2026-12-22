import React from "react";
import Modal from "../ui/Modal";
import DocumentScanner from "./DocumentScanner";
import { FINDING_OPTIONS, MAX_PAGES, MAX_PDF_MB, isTouchDevice, readUpload } from "./consentUpload";

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const field = "w-full border border-[#DFE3EB] rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400";
const label = "block text-xs font-medium text-gray-500 mb-1";
const btn = "px-4 py-2.5 text-sm font-medium rounded-lg disabled:opacity-50 disabled:cursor-not-allowed";

/** onSave({ title, signedOn, files, findings }, onProgress) rejects with a message for the user. */
export default function ConsentUploadDialog({ patientName, onSave, onClose }) {
  const [touch] = React.useState(() => isTouchDevice());
  const [files, setFiles] = React.useState([]);
  const [title, setTitle] = React.useState("");
  const [signedOn, setSignedOn] = React.useState(today);
  const [findings, setFindings] = React.useState({}); // questionId → detail text
  const [scanning, setScanning] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const inputRef = React.useRef(null);
  const pdf = files[0]?.type === "pdf" ? files[0] : null;
  const closeScanner = React.useCallback(() => setScanning(false), []);

  const addFiles = async (chosen) => {
    setError(""); setBusy("Datei wird gelesen …");
    try {
      const added = [];
      for (const f of chosen) added.push(await readUpload(f));
      const all = [...files, ...added];
      if (all.length > 1 && all.some((f) => f.type === "pdf")) throw new Error("Bitte lade entweder eine PDF-Datei oder einzelne Seiten als Fotos hoch, nicht beides.");
      if (all.length > MAX_PAGES) throw new Error(`Mehr als ${MAX_PAGES} Seiten sind nicht möglich.`);
      setFiles(all);
    } catch (e) { setError(e.message); }
    setBusy("");
  };

  const save = async () => {
    setError(""); setBusy("Wird verschlüsselt und gespeichert …");
    try {
      await onSave({
        title: title.trim() || "Aufklärungsbogen", signedOn, files,
        findings: FINDING_OPTIONS.filter((o) => o.questionId in findings).map((o) => ({ ...o, detailText: findings[o.questionId].trim() })),
      }, (done, total) => setBusy(`Wird verschlüsselt und gespeichert … ${Math.round((done / total) * 100)} %`));
    } catch (e) {
      console.error("Consent upload failed:", e);
      setError(e?.message || "Der Bogen konnte nicht gespeichert werden.");
      setBusy("");
    }
  };

  return (
    <Modal title="Unterschriebener Bogen" onClose={() => { if (!busy) onClose(); }} dismissible={false} z="z-50">
      <div className="p-5 space-y-5">
        {patientName && <p className="text-sm text-gray-600">Für {patientName}</p>}

        <div>
          {files.length > 0 && (pdf ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#DFE3EB] px-3 py-3 mb-3">
              <span className="text-sm text-gray-800 truncate">{pdf.name}</span>
              <button type="button" className="text-xs text-gray-500 hover:text-red-600" disabled={!!busy} onClick={() => setFiles([])}>Entfernen</button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3 mb-3">
              {files.map((f, i) => (
                <figure key={i} className="m-0" style={{ width: 104 }}>
                  <img src={f.src} alt={`Seite ${i + 1}`} className="w-full object-cover object-top rounded border border-[#DFE3EB]" style={{ aspectRatio: "210 / 297" }} />
                  <figcaption className="flex justify-between text-xs text-gray-500 mt-1">
                    <span>Seite {i + 1}</span>
                    <button type="button" className="hover:text-red-600" disabled={!!busy} aria-label={`Seite ${i + 1} entfernen`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>Entfernen</button>
                  </figcaption>
                </figure>
              ))}
            </div>
          ))}
          {!pdf && (
            <div className="flex flex-wrap gap-2">
              {touch && <button type="button" className={`${btn} bg-teal-600 text-white hover:bg-teal-700`} disabled={!!busy || files.length >= MAX_PAGES} onClick={() => { setError(""); setScanning(true); }}>{files.length ? "Weitere Seite scannen" : "Mit der Kamera scannen"}</button>}
              <button type="button" className={`${btn} border border-[#DFE3EB] text-gray-700 hover:bg-gray-50`} disabled={!!busy || files.length >= MAX_PAGES} onClick={() => inputRef.current?.click()}>{files.length ? "Weitere Datei auswählen" : "Datei auswählen"}</button>
            </div>
          )}
          <input ref={inputRef} type="file" accept="application/pdf,.pdf,image/*" multiple className="hidden" onChange={(e) => { const list = [...(e.target.files || [])]; e.target.value = ""; if (list.length) addFiles(list); }} />
          <p className="text-xs text-gray-500 mt-2">Eine PDF-Datei bis {MAX_PDF_MB} MB oder bis zu {MAX_PAGES} Seiten als JPG oder PNG.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={label}>Bezeichnung</span><input className={field} value={title} maxLength={80} placeholder="z. B. Botulinum, Perimed" onChange={(e) => setTitle(e.target.value)} /></label>
          <label><span className={label}>Unterschrieben am</span><input type="date" className={field} value={signedOn} max={today()} onChange={(e) => setSignedOn(e.target.value)} /></label>
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-gray-800">Wichtige Angaben aus dem Bogen</legend>
          <p className="text-xs text-gray-500 mt-0.5 mb-2">Die App liest den Bogen nicht aus. Was Du hier ankreuzt, erscheint in der Anamnese und als Hinweis vor jeder Behandlung.</p>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {FINDING_OPTIONS.map(({ questionId: id, questionLabel }) => (
              <div key={id}>
                <label className="flex items-center gap-2 py-1.5 text-sm text-gray-700">
                  <input type="checkbox" checked={id in findings} onChange={(e) => setFindings((f) => { const next = { ...f }; if (e.target.checked) next[id] = ""; else delete next[id]; return next; })} />
                  {questionLabel}
                </label>
                {id in findings && <input className={field} aria-label={`${questionLabel}, Details`} placeholder="Details" value={findings[id]} onChange={(e) => setFindings((f) => ({ ...f, [id]: e.target.value }))} />}
              </div>
            ))}
          </div>
        </fieldset>

        <p className="text-xs text-gray-500">Bitte prüfe, ob alle Seiten lesbar und beide Unterschriften zu sehen sind. Bewahre das Original auf.</p>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <div className="flex items-center justify-end gap-2 flex-wrap">
          {busy && <span className="text-xs text-gray-500 mr-auto" role="status">{busy}</span>}
          <button type="button" className={`${btn} border border-[#DFE3EB] text-gray-600 hover:bg-gray-50`} disabled={!!busy} onClick={onClose}>Abbrechen</button>
          <button type="button" className={`${btn} bg-gray-800 text-white hover:bg-gray-700`} disabled={!!busy || !files.length || !signedOn || signedOn > today()} onClick={save}>Speichern</button>
        </div>
      </div>
      {scanning && <DocumentScanner pageCount={files.length} maxPages={MAX_PAGES} onClose={closeScanner} onPage={(src) => setFiles((list) => [...list, { type: "image", name: `Seite ${list.length + 1}.jpg`, src }])} />}
    </Modal>
  );
}

import React from "react";
import { createPortal } from "react-dom";
import { compressImage } from "../treatment/TreatmentMap";
import Select from "../ui/Select";

// Photos of a Behandlungsdoku. The list (id, art, addedAt) is part of the document,
// the images are separate encrypted rows (lib/supabase/photos.js).

export const PHOTO_ARTEN = [["vorher", "Vorher"], ["nachher", "Nachher"], ["verlauf", "Verlauf"]];
const MAX_PHOTOS = 12;
const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "");
export const photoLabel = (p) => `${(PHOTO_ARTEN.find(([k]) => k === p.art) || ["", "Foto"])[1]}, hinzugefügt am ${fmtDT(p.addedAt)}`;

// Loads the images for a list of photos once: { srcs, error }
export function usePhotoSrcs(photos, load) {
  const [srcs, setSrcs] = React.useState({});
  const [error, setError] = React.useState("");
  const key = (photos || []).map((p) => p.id).join(",");
  React.useEffect(() => {
    const missing = key.split(",").filter((id) => id && !srcs[id]);
    if (!missing.length || !load) return undefined;
    let alive = true;
    load(missing)
      .then((got) => { if (alive) { setError(""); setSrcs((s) => ({ ...s, ...got })); } })
      .catch((e) => { if (alive) setError(e?.message || "Fotos konnten nicht geladen werden."); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { srcs, setSrcs, error };
}

export function PhotoGrid({ photos, srcs, onOpen, onRemove, size = 130 }) {
  return (
    <div className="flex flex-wrap gap-3">
      {photos.map((p) => (
        <figure key={p.id} className="m-0" style={{ width: size }}>
          <button type="button" className="block w-full rounded-lg overflow-hidden border border-[#DFE3EB] bg-gray-50 hover:border-blue-300 transition" style={{ aspectRatio: "3 / 4" }} disabled={!srcs[p.id]} onClick={() => onOpen(p)} aria-label={`${photoLabel(p)}, vergrößern`}>
            {srcs[p.id] ? <img src={srcs[p.id]} alt={photoLabel(p)} className="w-full h-full object-cover" /> : <span className="text-xs text-gray-400">Wird geladen …</span>}
          </button>
          <figcaption className="text-[11px] text-gray-500 mt-1 flex items-start justify-between gap-1">
            <span>{fmtDT(p.addedAt)}</span>
            {onRemove && <button type="button" className="text-gray-400 hover:text-red-600" onClick={() => onRemove(p)}>Entfernen</button>}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function PhotoLightbox({ photo, src, onClose }) {
  React.useEffect(() => {
    // Capture phase: Escape closes the photo, not the Behandlung behind it
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={photoLabel(photo)} className="fixed inset-0 z-[70] bg-black/80 flex flex-col items-center justify-center p-4 gap-3" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <img src={src} alt={photoLabel(photo)} className="max-w-full object-contain rounded" style={{ maxHeight: "82vh" }} onClick={(e) => e.stopPropagation()} />
      <div className="flex items-center gap-4 text-sm text-white" onClick={(e) => e.stopPropagation()}>
        <span>{photoLabel(photo)}</span>
        <a className="underline" href={src} download={`Foto_${photo.art}_${(photo.addedAt || "").slice(0, 10)}.jpg`}>Herunterladen</a>
        <button type="button" className="underline" onClick={onClose}>Schließen</button>
      </div>
    </div>,
    document.body
  );
}

export default function TreatmentPhotos({ photos, documentId, locked, photoApi, onChange }) {
  const { srcs, setSrcs, error: loadError } = usePhotoSrcs(photos, photoApi.load);
  const [art, setArt] = React.useState(() => (photos.some((p) => p.art === "vorher") ? "nachher" : "vorher"));
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [open, setOpen] = React.useState(null);
  const close = React.useCallback(() => setOpen(null), []);
  const inputRef = React.useRef(null);

  const addFiles = async (files) => {
    setError("");
    const room = MAX_PHOTOS - photos.length;
    const list = files.slice(0, Math.max(0, room));
    const added = [], got = {};
    let problem = files.length > list.length ? `Höchstens ${MAX_PHOTOS} Fotos pro Behandlung.` : "";
    for (const [i, file] of list.entries()) {
      setBusy(`Foto ${i + 1} von ${list.length} wird verschlüsselt und gespeichert …`);
      try {
        const src = await compressImage(file, 1400, 0.8);
        const id = crypto.randomUUID();
        await photoApi.save(documentId, id, src);
        added.push({ id, art, addedAt: new Date().toISOString() });
        got[id] = src;
      } catch (e) {
        console.error("Photo upload failed:", e);
        problem = e?.message || `${file.name} konnte nicht gelesen werden. Bitte verwende JPG oder PNG.`;
        break;
      }
    }
    if (added.length) { setSrcs((s) => ({ ...s, ...got })); onChange((current) => [...current, ...added]); }
    setBusy(""); setError(problem);
  };

  return (
    <div>
      {PHOTO_ARTEN.map(([k, label]) => {
        const own = photos.filter((p) => (p.art || "verlauf") === k);
        if (!own.length) return null;
        return (
          <div key={k} className="mb-4">
            <p className="text-xs font-medium text-gray-600 mb-1.5">{label}</p>
            <PhotoGrid photos={own} srcs={srcs} onOpen={setOpen} onRemove={locked ? undefined : (p) => onChange((current) => current.filter((x) => x.id !== p.id))} />
          </div>
        );
      })}
      <div className="flex items-center gap-2 flex-wrap">
        <Select aria-label="Art der Fotos" className="border border-[#DFE3EB] rounded px-2.5 py-1.5 text-sm bg-white" value={art} onChange={(e) => setArt(e.target.value)}>
          {PHOTO_ARTEN.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </Select>
        <button type="button" className="px-3 py-1.5 text-xs font-medium rounded border border-[#DFE3EB] text-gray-700 hover:bg-gray-50 disabled:opacity-50" disabled={!!busy || photos.length >= MAX_PHOTOS} onClick={() => inputRef.current?.click()}>Fotos hinzufügen</button>
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ""; if (files.length) addFiles(files); }} />
        {busy && <span className="text-xs text-gray-500" role="status">{busy}</span>}
      </div>
      {(error || loadError) && <p className="text-xs text-red-600 mt-1.5" role="alert">{error || loadError}</p>}
      <p className="text-xs text-gray-500 mt-1.5">Intern, nicht auf dem PDF. Entfernte Fotos bleiben im Verlauf sichtbar.</p>
      {open && srcs[open.id] && <PhotoLightbox photo={open} src={srcs[open.id]} onClose={close} />}
    </div>
  );
}

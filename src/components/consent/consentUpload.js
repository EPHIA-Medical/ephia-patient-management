import { jsPDF } from "jspdf";
import { compressImage } from "../treatment/TreatmentMap";
import { CRITICAL_CATEGORIES } from "../../utils/criticalFindings";

// A signed Aufklärungsbogen from paper or another provider: either one PDF or scanned pages.
//
// document.consentUpload = {
//   title, signedOn (yyyy-mm-dd), uploadedAt, complete,
//   files: [{ type: "image" | "pdf", name, parts: [uuid, …] }],
//   findings: [{ questionId, questionLabel, detailText }],
// }
// The files are separate encrypted rows (lib/supabase/photos.js), cut into parts because a
// row is limited to 3 million characters. `complete` is set once every part is stored.

export const MAX_PAGES = 20;
export const MAX_PDF_MB = 15;
const PART_CHARS = 2000000; // about 2.7 million once encrypted

export const isUploadedConsent = (doc) => !!doc?.consentUpload;
export const uploadedConsentStatus = (doc) => (doc.consentUpload.complete ? "Unterschrieben" : "Upload unvollständig");

export function splitParts(src, size = PART_CHARS) {
  const parts = [];
  for (let i = 0; i < src.length; i += size) parts.push(src.slice(i, i + size));
  return parts;
}

/** Phones and tablets: finger as main pointer, or an iPad that calls itself a Mac. */
export function isTouchDevice(win = window) {
  const nav = win.navigator;
  return !!win.matchMedia?.("(pointer: coarse)").matches
    || /iPhone|iPad|iPod|Android/i.test(nav.userAgent)
    || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

// Same ids as the questionnaire categories, so the red note on the patient page picks them up
export const FINDING_OPTIONS = CRITICAL_CATEGORIES.map((c) => ({ questionId: `upload_${c.key}`, questionLabel: c.label }));

const readDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(new Error(`${file.name} konnte nicht gelesen werden.`));
  r.readAsDataURL(file);
});

/** Reads a chosen file into { type, name, src }; throws a message for the user. */
export async function readUpload(file) {
  const head = new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer());
  if (head.includes("%PDF-")) {
    if (file.size > MAX_PDF_MB * 1024 * 1024) throw new Error(`${file.name} ist größer als ${MAX_PDF_MB} MB. Bitte verkleinere die Datei.`);
    const src = await readDataUrl(file);
    return { type: "pdf", name: file.name, src: `data:application/pdf;base64,${src.slice(src.indexOf(",") + 1)}` };
  }
  try {
    return { type: "image", name: file.name, src: await compressImage(file, 2339, 0.82) };
  } catch {
    throw new Error(`${file.name} konnte nicht gelesen werden. Bitte verwende PDF, JPG oder PNG.`);
  }
}

const pdfBlob = (src) => {
  const bin = atob(src.slice(src.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "application/pdf" });
};

function pagesToPdf(srcs) {
  let pdf = null;
  for (const src of srcs) {
    const probe = pdf || new jsPDF({ unit: "mm", format: "a4" });
    const { width, height } = probe.getImageProperties(src);
    const orientation = width > height ? "landscape" : "portrait";
    if (!pdf) pdf = new jsPDF({ unit: "mm", format: "a4", orientation });
    else pdf.addPage("a4", orientation);
    const [pw, ph] = orientation === "landscape" ? [297, 210] : [210, 297];
    const scale = Math.min(pw / width, ph / height);
    pdf.addImage(src, "JPEG", (pw - width * scale) / 2, (ph - height * scale) / 2, width * scale, height * scale);
  }
  return pdf.output("blob");
}

/** Loads all files of an uploaded form: { files: [{ type, name, src }], blob } (blob = one PDF). */
export async function loadConsentUpload(doc, load) {
  const list = doc.consentUpload.files;
  const got = await load(list.flatMap((f) => f.parts));
  const files = list.map((f) => {
    if (f.parts.some((id) => got[id] == null)) throw new Error("Der Bogen ist nicht vollständig gespeichert. Bitte lade ihn erneut hoch.");
    return { type: f.type, name: f.name, src: f.parts.map((id) => got[id]).join("") };
  });
  return { files, blob: files[0].type === "pdf" ? pdfBlob(files[0].src) : pagesToPdf(files.map((f) => f.src)) };
}

export function consentUploadFilename(doc) {
  const name = [doc.patient?.vorname, doc.patient?.nachname].filter(Boolean).join("_") || "Patient";
  return `Aufklaerung_${doc.consentUpload.title}_${name}_${doc.consentUpload.signedOn}`.replace(/[^\wÄÖÜäöüß-]+/g, "_") + ".pdf";
}

/** Share sheet on phones and tablets, download elsewhere. */
export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: "application/pdf" });
  if (isTouchDevice() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

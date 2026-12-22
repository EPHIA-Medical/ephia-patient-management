import { SUPABASE_URL, SUPABASE_ANON_KEY, pgv } from "./client";
import { encryptData, decryptData } from "../crypto";

// Photos of a Behandlungsdoku (vorher, nachher, Verlauf) and the files of an uploaded
// Aufklärungsbogen (consentUpload.js, cut into parts). One encrypted row per photo or part in
// `treatment_photos` (migration 0011), loaded only when needed: the documents themselves are
// all fetched at login and must stay small. Which photo belongs where is in
// treatmentDoc.photos inside the encrypted document.

const headers = (token, extra) => ({ "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, ...extra });
const BATCH = 8;

async function failure(res, label) {
  let body = {};
  try { body = await res.json(); } catch { /* no json body */ }
  // Table missing: migration 0011 has not been run yet
  if (res.status === 404 || body.code === "PGRST205" || body.code === "42P01") return new Error("Der Speicher für Fotos und Scans ist noch nicht eingerichtet. Bitte wende Dich an customerlove@ephia.de.");
  return new Error(`${label} (${res.status})${body.message ? `: ${body.message}` : ""}`);
}

export async function savePhoto({ token, userId, mek, documentId, id, src }) {
  if (!mek) throw new Error("Verschlüsselung ist nicht entsperrt. Bitte melde Dich neu an.");
  const { ciphertext, iv } = await encryptData({ src }, mek);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/treatment_photos`, {
    method: "POST",
    headers: headers(token, { Prefer: "return=minimal" }),
    body: JSON.stringify({ id, user_id: userId, document_id: documentId, data: ciphertext, iv }),
  });
  if (!res.ok) throw await failure(res, "Datei konnte nicht gespeichert werden");
}

/** Returns { id: dataUrl } for the ids that exist. */
export async function loadPhotos({ token, userId, mek, ids }) {
  const out = {};
  for (let i = 0; i < ids.length; i += BATCH) {
    const list = ids.slice(i, i + BATCH).map(pgv).join(",");
    const res = await fetch(`${SUPABASE_URL}/rest/v1/treatment_photos?user_id=eq.${pgv(userId)}&id=in.(${list})&select=id,data,iv`, { headers: headers(token) });
    if (!res.ok) throw await failure(res, "Dateien konnten nicht geladen werden");
    for (const row of await res.json()) out[row.id] = (await decryptData(row.data, row.iv, mek)).src;
  }
  return out;
}

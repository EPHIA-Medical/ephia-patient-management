// Turns inbox entries from admin.ephia.de into patients and back
// (see courseSync.js for the why and the crypto).
//
// startCourseSync() runs once right away and then whenever the inbox changes:
// a Supabase Realtime channel on the account's own inbox rows nudges it, and a
// poll while the tab is visible covers a dropped socket. Every run reads the
// inbox itself, so a nudge carries no data that is trusted.

import { SUPABASE_URL, SUPABASE_ANON_KEY, pgv } from "./supabase/client.js";
import { API_URL } from "./shareApi.js";
import { encryptData, decryptData, computePatientHash, getPatientIdentifier } from "./crypto.js";
import {
  decryptInboxEntry, openCourseSyncPrivateKey, mergeCoursePatient, removeKurstermin, isUntouchedCoursePatient, inboxAction,
  courseBehandlung, isUntouchedCourseBehandlung, updatedCourseBehandlung,
} from "./courseSync.js";

const POLL_MS = 30000;
const HEARTBEAT_MS = 25000;
const RECONNECT_MS = 10000;

const headers = (token, extra = {}) => ({ "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, ...extra });

async function api(token, path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: headers(token, init.headers) });
  if (!res.ok) {
    const err = new Error(`course sync: ${init.method || "GET"} ${path.split("?")[0]} (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const REPRESENTATION = { Prefer: "return=representation" };

async function readPatient(token, mek, id) {
  const rows = await api(token, `patients?id=eq.${pgv(id)}`);
  const rec = rows[0];
  if (!rec) return null;
  let data = rec.data;
  if (rec.encryption_version >= 1 && rec.iv && typeof data === "string") data = await decryptData(data, rec.iv, mek);
  return { rec, data: data && typeof data === "object" ? data : null };
}

async function writePatient(token, mek, id, data) {
  const hash = await computePatientHash(getPatientIdentifier(data), mek);
  const { ciphertext, iv } = await encryptData(data, mek);
  await api(token, `patients?id=eq.${pgv(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ data: ciphertext, iv, patient_hash: hash, email: hash, encryption_version: 1 }),
  });
}

// The Behandlung the import made for one booking: { id, data } or null.
async function findCourseBehandlung(token, mek, patientId, ref) {
  const rows = await api(token, `behandlungen?patient_id=eq.${pgv(patientId)}`);
  for (const rec of rows) {
    let data = rec.data;
    if (rec.encryption_version >= 1 && rec.iv && typeof data === "string") {
      try { data = await decryptData(data, rec.iv, mek); } catch (e) { continue; }
    }
    if (data && typeof data === "object" && data.kursRef === ref) return { id: rec.id, data };
  }
  return null;
}

const terminOf = (data, ref) => (data && Array.isArray(data.kurstermine) ? data.kurstermine.find((t) => t && t.ref === ref) : null) || null;

// Keeps the planned Behandlung of a booking in step. `prevTermin` is the
// course day as it was stored before this import (null on a first import).
// A booking imported before, whose Behandlung is gone, gets none back: the
// practice deleted it. Never fails the import; the next change retries.
async function ensureCourseBehandlung(token, mek, userId, patientId, termin, prevTermin) {
  try {
    if (!termin || !termin.datum) return;
    const found = await findCourseBehandlung(token, mek, patientId, termin.ref);
    if (found) {
      const next = prevTermin ? updatedCourseBehandlung(found.data, prevTermin, termin) : null;
      if (!next) return;
      const { ciphertext, iv } = await encryptData(next, mek);
      await api(token, `behandlungen?id=eq.${pgv(found.id)}`, { method: "PATCH", body: JSON.stringify({ data: ciphertext, iv, encryption_version: 2 }) });
      return;
    }
    if (prevTermin) return;
    const { ciphertext, iv } = await encryptData(courseBehandlung(termin), mek);
    await api(token, "behandlungen", { method: "POST", body: JSON.stringify({ user_id: userId, patient_id: patientId, data: ciphertext, iv, encryption_version: 2 }) });
  } catch (e) {
    if (e && (e.status === 401 || e.status === 403)) throw e;
    console.error("[course sync] Behandlung for booking failed:", termin && termin.ref, e);
  }
}

// On a cancellation: deletes the Behandlung of the booking if it is still as
// created and no document hangs on it. Anything worked on stays.
async function removeCourseBehandlung(token, mek, patientId, ref) {
  const found = await findCourseBehandlung(token, mek, patientId, ref);
  if (!found || !isUntouchedCourseBehandlung(found.data)) return;
  const docs = await api(token, `documents?behandlung_id=eq.${pgv(found.id)}&select=id&limit=1`);
  if (docs.length > 0) return;
  await api(token, `behandlungen?id=eq.${pgv(found.id)}`, { method: "DELETE" });
}

async function hasServerRecords(token, patientId) {
  const [beh, docs] = await Promise.all([
    api(token, `behandlungen?patient_id=eq.${pgv(patientId)}&select=id&limit=1`),
    api(token, `documents?patient_id=eq.${pgv(patientId)}&select=id&limit=1`),
  ]);
  return beh.length > 0 || docs.length > 0;
}

// One pass over the inbox. Returns { added, merged, updated, removed, kept }:
// merged = a booking of somebody who already was a patient of this practice.
export async function runCourseSyncOnce({ userId, token, mek, hasLocalRecords = () => false }) {
  const counts = { added: 0, merged: 0, updated: 0, removed: 0, kept: 0 };
  const rows = await api(token, `course_patient_inbox?user_id=eq.${pgv(userId)}&or=(revoked_at.not.is.null,ciphertext.not.is.null)&order=created_at.asc`);
  if (!rows || rows.length === 0) return counts;

  let privateKey = null;
  const getPrivateKey = async () => {
    if (privateKey) return privateKey;
    const profiles = await api(token, `profiles?id=eq.${pgv(userId)}&select=course_sync_private_key,course_sync_private_key_iv`);
    const p = profiles[0];
    if (!p || !p.course_sync_private_key || !p.course_sync_private_key_iv) throw new Error("course sync: no key on this account");
    privateKey = await openCourseSyncPrivateKey(p.course_sync_private_key, p.course_sync_private_key_iv, mek);
    return privateKey;
  };

  // Marks a row done. The tag in the filter keeps a row that admin.ephia.de
  // replaced in the meantime pending for the next pass.
  const markImported = (row, fields) => api(token, `course_patient_inbox?id=eq.${pgv(row.id)}&tag=eq.${pgv(row.tag)}`, {
    method: "PATCH",
    body: JSON.stringify({ wrapped_key: null, iv: null, ciphertext: null, imported_tag: row.tag, imported_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...fields }),
  });

  for (const row of rows) {
    try {
      const action = inboxAction(row);

      if (action === "remove") {
        const patient = row.patient_id ? await readPatient(token, mek, row.patient_id) : null;
        if (patient && patient.data) {
          const email = (patient.data.email || "").toLowerCase();
          await removeCourseBehandlung(token, mek, row.patient_id, row.ref);
          const remaining = removeKurstermin(patient.data, row.ref);
          const otherDays = Array.isArray(remaining.kurstermine) && remaining.kurstermine.length > 0;
          const removable = row.created_patient
            && !otherDays
            && isUntouchedCoursePatient(remaining)
            && !hasLocalRecords(row.patient_id, email)
            && !(await hasServerRecords(token, row.patient_id));
          if (removable) {
            await api(token, `activity_log?patient_id=eq.${pgv(row.patient_id)}`, { method: "DELETE" });
            await api(token, `patients?id=eq.${pgv(row.patient_id)}`, { method: "DELETE" });
            counts.removed += 1;
          } else {
            // Worked on, the practice's own patient, or booked on another course
            // day too: it stays, only this course day goes.
            await writePatient(token, mek, row.patient_id, remaining);
            if (row.created_patient && otherDays) {
              // The patient exists because of the import. Hand that fact to the
              // remaining bookings, so the last cancellation can still clean up.
              await api(token, `course_patient_inbox?user_id=eq.${pgv(userId)}&patient_id=eq.${pgv(row.patient_id)}&id=neq.${pgv(row.id)}`, {
                method: "PATCH",
                body: JSON.stringify({ created_patient: true }),
              });
              // Rows of this same pass were read before that update.
              for (const r of rows) if (r.id !== row.id && r.patient_id === row.patient_id) r.created_patient = true;
            }
            counts.kept += 1;
          }
        }
        await api(token, `course_patient_inbox?id=eq.${pgv(row.id)}&revoked_at=not.is.null`, { method: "DELETE" });
        continue;
      }

      if (action === "clear") { await markImported(row, {}); continue; }
      if (action !== "import") continue;

      const payload = await decryptInboxEntry(await getPrivateKey(), userId, row);

      if (row.patient_id) {
        // Changed booking (other time, corrected contact data): same patient.
        const patient = await readPatient(token, mek, row.patient_id);
        if (patient && patient.data) {
          const merged = mergeCoursePatient(patient.data, payload, row.ref);
          await writePatient(token, mek, row.patient_id, merged);
          await ensureCourseBehandlung(token, mek, userId, row.patient_id, terminOf(merged, row.ref), terminOf(patient.data, row.ref));
          counts.updated += 1;
        }
        // Gone: the practice deleted the patient on purpose, so it is not brought back.
        await markImported(row, {});
        continue;
      }

      const fresh = mergeCoursePatient(null, payload, row.ref);
      if (!fresh.email) {
        // Without an address the only match would be the name, and two people
        // can share one. Never merged, never created: bookings always carry an
        // address, so this entry is malformed.
        console.warn("[course sync] entry without e-mail address skipped:", row.id);
        await markImported(row, {});
        continue;
      }
      const hash = await computePatientHash(getPatientIdentifier(fresh), mek);
      const existing = await api(token, `patients?user_id=eq.${pgv(userId)}&patient_hash=eq.${pgv(hash)}`);
      if (existing.length > 0) {
        // Already a patient of this practice: add the course day, never delete on cancel.
        const patient = await readPatient(token, mek, existing[0].id);
        if (patient && patient.data) {
          const merged = mergeCoursePatient(patient.data, payload, row.ref);
          await writePatient(token, mek, existing[0].id, merged);
          await markImported(row, { patient_id: existing[0].id, created_patient: false });
          await ensureCourseBehandlung(token, mek, userId, existing[0].id, terminOf(merged, row.ref), terminOf(patient.data, row.ref));
        } else {
          await markImported(row, { patient_id: existing[0].id, created_patient: false });
        }
        counts.merged += 1;
      } else {
        const { ciphertext, iv } = await encryptData(fresh, mek);
        const created = await api(token, "patients", {
          method: "POST",
          headers: REPRESENTATION,
          body: JSON.stringify({ user_id: userId, email: hash, patient_hash: hash, data: ciphertext, iv, encryption_version: 1 }),
        });
        await markImported(row, { patient_id: created[0].id, created_patient: true });
        await ensureCourseBehandlung(token, mek, userId, created[0].id, terminOf(fresh, row.ref), null);
        counts.added += 1;
      }
    } catch (e) {
      if (e && (e.status === 401 || e.status === 403)) throw e;
      console.error("[course sync] entry failed:", row.id, e);
    }
  }
  return counts;
}

// Whether this account may see the "EPHIA-Kurse" settings: only accounts that
// are a Dozent:in in admin.ephia.de. Our API asks there. Any failure means no.
export async function fetchCourseSyncAllowed(token) {
  try {
    const res = await fetch(`${API_URL}/api/course-sync/eligibility`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return false;
    return (await res.json()).eligible === true;
  } catch (e) {
    return false;
  }
}

export function courseSyncNotice({ added, merged = 0, removed }) {
  const parts = [];
  if (added === 1) parts.push("1 Patient:in aus Deinem Kurs hinzugefügt");
  else if (added > 1) parts.push(`${added} Patient:innen aus Deinem Kurs hinzugefügt`);
  if (merged === 1) parts.push("1 bestehende Patient:in um einen Kurstermin ergänzt");
  else if (merged > 1) parts.push(`${merged} bestehende Patient:innen um einen Kurstermin ergänzt`);
  if (removed === 1) parts.push("1 stornierte Buchung entfernt");
  else if (removed > 1) parts.push(`${removed} stornierte Buchungen entfernt`);
  return parts.join(", ");
}

// Minimal Supabase Realtime (Phoenix channels) listener for the account's own
// inbox rows. Only used as a nudge; returns a function that closes it.
function openInboxChannel({ userId, getToken, onChange }) {
  if (typeof WebSocket === "undefined") return () => {};
  let ws = null;
  let heartbeat = null;
  let retry = null;
  let closed = false;
  let ref = 0;
  const topic = `realtime:course-inbox-${userId}`;
  const send = (event, payload, t = topic) => {
    if (!ws || ws.readyState !== 1) return;
    const msg = { topic: t, event, payload, ref: String(++ref) };
    if (t === topic) msg.join_ref = "1";
    ws.send(JSON.stringify(msg));
  };

  const connect = () => {
    if (closed) return;
    const token = getToken();
    if (!token) { retry = setTimeout(connect, RECONNECT_MS); return; }
    ws = new WebSocket(`${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}&vsn=1.0.0`);
    ws.onopen = () => {
      send("phx_join", {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: "" },
          postgres_changes: [{ event: "*", schema: "public", table: "course_patient_inbox", filter: `user_id=eq.${userId}` }],
        },
        access_token: token,
      });
      heartbeat = setInterval(() => send("heartbeat", {}, "phoenix"), HEARTBEAT_MS);
    };
    ws.onmessage = (msg) => {
      try { if (JSON.parse(msg.data).event === "postgres_changes") onChange(); } catch (e) { /* not ours */ }
    };
    ws.onclose = () => {
      clearInterval(heartbeat);
      if (!closed) retry = setTimeout(connect, RECONNECT_MS);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* closing anyway */ } };
  };
  connect();

  return () => {
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(retry);
    try { if (ws) ws.close(); } catch (e) { /* already closed */ }
  };
}

// Keeps the patient list in step with the inbox while the app is open.
//   getToken / getMEK   current access token and key (null once logged out)
//   hasLocalRecords     (patientId, email) → true if the app knows documents for the patient
//   onChanged(counts, initial)  patients were added, changed or removed
export function startCourseSync({ userId, getToken, getMEK, hasLocalRecords, onChanged }) {
  let stopped = false;
  let running = false;
  let again = false;
  let first = true;

  const run = async () => {
    if (stopped) return;
    if (running) { again = true; return; }
    const token = getToken();
    const mek = getMEK();
    if (!token || !mek) return;
    running = true;
    try {
      const counts = await runCourseSyncOnce({ userId, token, mek, hasLocalRecords });
      if (!stopped && counts.added + counts.merged + counts.updated + counts.removed + counts.kept > 0) await onChanged(counts, first);
      first = false;
    } catch (e) {
      console.warn("[course sync] run failed:", e);
    } finally {
      running = false;
      if (again) { again = false; run(); }
    }
  };

  const closeChannel = openInboxChannel({ userId, getToken, onChange: run });
  const poll = setInterval(() => { if (typeof document === "undefined" || document.visibilityState === "visible") run(); }, POLL_MS);
  const onVisible = () => { if (document.visibilityState === "visible") run(); };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
  run();

  return () => {
    stopped = true;
    closeChannel();
    clearInterval(poll);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
  };
}

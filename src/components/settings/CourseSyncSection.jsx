import React, { useEffect, useRef, useState } from "react";
import Spinner from "../ui/Spinner";
import { SUPABASE_URL, SUPABASE_ANON_KEY, pgv } from "../../lib/supabase/client";
import { showToast } from "../../utils/toast";
import { generateCourseSyncKeyPair, sealCourseSyncPrivateKey, newLinkCode, linkCodeHash, LINK_CODE_MINUTES } from "../../lib/courseSync";

// ═══════════════════ Einstellungen: EPHIA-Kurse ═══════════════════
//
// For Dozent:innen of EPHIA courses. Connects this account to their profile in
// admin.ephia.de so the Proband:innen of their course days arrive as patients
// (lib/courseSync.js). The menu entry only shows once this page was opened
// (admin.ephia.de links to it), so other practices never see it.

export const COURSE_SYNC_SEEN_KEY = "ephia_course_sync_seen";
export function courseSyncSeen() {
  try { return localStorage.getItem(COURSE_SYNC_SEEN_KEY) === "1"; } catch (e) { return false; }
}

const SELECT = "course_sync_public_key,course_sync_code_expires_at,course_sync_linked_at";
const fmtDay = (iso) => new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

export default function CourseSyncSection({ session, currentMEK, userId, onChange }) {
  const [state, setState] = useState(null); // null = loading; { linkedAt, codeExpiresAt }
  const [code, setCode] = useState(""); // only in memory: the profile stores its hash
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef(null);

  const headers = { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` };
  const profileUrl = `${SUPABASE_URL}/rest/v1/profiles?id=eq.${pgv(userId)}`;

  const load = async () => {
    const res = await fetch(`${profileUrl}&select=${SELECT}`, { headers });
    if (!res.ok) throw new Error(String(res.status));
    const p = (await res.json())[0] || {};
    const next = { linkedAt: p.course_sync_linked_at || null, codeExpiresAt: p.course_sync_code_expires_at || null };
    setState(next);
    return next;
  };

  useEffect(() => {
    try { localStorage.setItem(COURSE_SYNC_SEEN_KEY, "1"); } catch (e) { /* private mode */ }
    firstLoad();
    return () => clearInterval(timer.current);
  }, []);

  // Unknown is not "not connected": setting up again would cut an existing
  // connection, so that button only shows once the status is known.
  const firstLoad = () => {
    setError("");
    load().catch(() => { setState({ unknown: true }); setError("Der Status konnte nicht geladen werden."); });
  };

  // While a code is open, watch for admin.ephia.de redeeming it.
  useEffect(() => {
    clearInterval(timer.current);
    if (!code) return undefined;
    timer.current = setInterval(async () => {
      try {
        const next = await load();
        if (next.linkedAt) { setCode(""); showToast("Verbunden. Die Patient:innen Deiner Kurse erscheinen jetzt automatisch."); }
        else if (!next.codeExpiresAt || new Date(next.codeExpiresAt) <= new Date()) setCode("");
      } catch (e) { /* next tick */ }
    }, 4000);
    return () => clearInterval(timer.current);
  }, [code]);

  const patchProfile = async (fields) => {
    const res = await fetch(profileUrl, { method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(fields) });
    if (!res.ok) throw new Error(String(res.status));
  };

  const start = async () => {
    if (busy || !state || state.unknown || state.linkedAt) return;
    if (!currentMEK) { setError("Deine Verschlüsselung ist nicht entsperrt. Bitte melde Dich ab und wieder an."); return; }
    setBusy(true); setError("");
    try {
      const pair = await generateCourseSyncKeyPair();
      const sealed = await sealCourseSyncPrivateKey(pair.privateKeyPkcs8, currentMEK);
      const nextCode = newLinkCode();
      const expires = new Date(Date.now() + LINK_CODE_MINUTES * 60000).toISOString();
      await patchProfile({
        course_sync_public_key: pair.publicKeySpki,
        ...sealed,
        course_sync_code_hash: await linkCodeHash(nextCode),
        course_sync_code_expires_at: expires,
        course_sync_linked_at: null,
      });
      setCode(nextCode);
      setState({ linkedAt: null, codeExpiresAt: expires });
      if (onChange) onChange(true); // the app starts watching the inbox
    } catch (e) {
      console.error("[course sync] setup failed:", e);
      setError("Die Verbindung konnte nicht vorbereitet werden. Bitte versuch es noch einmal.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      // The inbox first, and only on success the link: entries left behind
      // without a connection could later be read as cancelled bookings.
      // Entries not yet imported are of no use without the key. Patients stay.
      const cleared = await fetch(`${SUPABASE_URL}/rest/v1/course_patient_inbox?user_id=eq.${pgv(userId)}`, { method: "DELETE", headers });
      if (!cleared.ok) throw new Error(`inbox ${cleared.status}`);
      await patchProfile({
        course_sync_public_key: null, course_sync_private_key: null, course_sync_private_key_iv: null,
        course_sync_code_hash: null, course_sync_code_expires_at: null, course_sync_linked_at: null,
      });
      setCode(""); setConfirmOff(false);
      setState({ linkedAt: null, codeExpiresAt: null });
      if (onChange) onChange(false);
      showToast("Verbindung getrennt.");
    } catch (e) {
      console.error("[course sync] disconnect failed:", e);
      setError("Die Verbindung konnte nicht getrennt werden. Bitte versuch es noch einmal.");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <div className="py-6 flex justify-center"><Spinner className="h-5 w-5 text-gray-400" /></div>;

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-lg bg-gray-50">
        <p className="text-sm text-gray-700 mb-1">Für Dozent:innen von EPHIA-Kursen</p>
        <p className="text-xs text-gray-500 leading-relaxed">
          Verbinde dieses Konto mit Deinem Profil auf admin.ephia.de. Die Proband:innen Deiner Kurstermine erscheinen dann automatisch
          als Patient:innen, mit Name, Kontaktdaten und Kurstermin. Wird eine Buchung storniert, verschwindet die Patient:in wieder,
          solange Du für sie noch nichts dokumentiert hast.
        </p>
        <p className="text-xs text-gray-500 leading-relaxed mt-2">
          Die Daten werden auf dem Weg hierher für Dein Konto verschlüsselt und erst in Deinem Browser entschlüsselt.
        </p>
      </div>

      {state.linkedAt && (
        <div className="p-4 rounded-lg bg-gray-50">
          <p className="text-sm text-gray-700 mb-1">Verbunden seit {fmtDay(state.linkedAt)}</p>
          <p className="text-xs text-gray-500 mb-3">Neue Buchungen erscheinen, sobald Du angemeldet bist.</p>
          {!confirmOff ? (
            <button className="text-xs text-red-600 hover:text-red-700 font-medium" onClick={() => setConfirmOff(true)}>Verbindung trennen</button>
          ) : (
            <div>
              <p className="text-xs text-gray-600 mb-2">Es kommen dann keine neuen Patient:innen aus Deinen Kursen mehr an. Bereits angelegte Patient:innen bleiben.</p>
              <div className="flex gap-2">
                <button className="px-3 py-1.5 text-xs rounded border border-[#DFE3EB] text-gray-600 hover:bg-white" disabled={busy} onClick={() => setConfirmOff(false)}>Abbrechen</button>
                <button className="px-3 py-1.5 text-xs rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1.5" disabled={busy} onClick={disconnect}>
                  {busy && <Spinner className="h-3 w-3" />}Trennen
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!state.linkedAt && code && (
        <div className="p-4 rounded-lg bg-gray-50">
          <p className="text-sm text-gray-700 mb-2">Dein Verbindungscode</p>
          <p className="font-mono text-2xl tracking-widest text-gray-900 select-all mb-3">{code}</p>
          <ol className="text-xs text-gray-500 leading-relaxed list-decimal ml-4 space-y-1">
            <li>Öffne admin.ephia.de und dort „Mein Profil“.</li>
            <li>Gib den Code unter „Patient Management System“ ein.</li>
            <li>Diese Seite zeigt die Verbindung von selbst an. Der Code gilt {LINK_CODE_MINUTES} Minuten und nur einmal.</li>
          </ol>
        </div>
      )}

      {state.unknown && (
        <button className="px-3 py-1.5 text-xs rounded border border-[#DFE3EB] text-gray-600 hover:bg-gray-50" onClick={() => { setState(null); firstLoad(); }}>Erneut laden</button>
      )}

      {!state.unknown && !state.linkedAt && !code && (
        <button className="px-4 py-2 text-sm rounded-lg bg-gray-900 text-white font-medium hover:bg-gray-800 transition inline-flex items-center gap-2 disabled:opacity-60" disabled={busy} onClick={start}>
          {busy && <Spinner className="h-3.5 w-3.5" />}Verbindung einrichten
        </button>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

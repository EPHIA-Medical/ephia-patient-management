import { upcomingKurstermin } from "../lib/courseSync.js";

// The next appointment of each patient from today on: a planned Behandlung of the practice or a
// course day that came in through the EPHIA course sync, whichever is earlier.
// Returns a Map of patient id -> { datum, zeit, titel, ort }.
export function nextTermine(patients, behandlungen, todayIso) {
  const key = (t) => `${t.datum} ${t.zeit || ""}`;
  const out = new Map();
  const offer = (patientId, t) => {
    if (!patientId || !t.datum || t.datum < todayIso) return;
    const cur = out.get(patientId);
    if (!cur || key(t) < key(cur)) out.set(patientId, t);
  };
  for (const b of behandlungen || []) {
    offer(b._patientId, { datum: String(b.datum || "").slice(0, 10), zeit: b.zeit || "", titel: b.titel || "", ort: "" });
  }
  for (const p of patients || []) {
    const d = typeof p.data === "object" && p.data !== null ? p.data : {};
    const k = upcomingKurstermin(d, todayIso);
    if (k) offer(p.id, { datum: k.datum, zeit: k.uhrzeit || "", titel: k.behandlung || k.kurs || "", ort: k.ort || "" });
  }
  return out;
}

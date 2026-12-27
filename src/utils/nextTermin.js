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

// Every appointment for the "Termine" page, earliest first: Behandlungen plus course days that
// have no Behandlung of their own (imported before those were created). With `todayIso` only
// those from that day on, without it past ones too.
// Each entry: { key, patientId, behandlungId, datum, zeit, titel, ort, kurs }.
export function upcomingTermine(patients, behandlungen, todayIso = "") {
  const out = [];
  const withBehandlung = new Set();
  for (const b of behandlungen || []) {
    if (b.kursRef) withBehandlung.add(b.kursRef);
    const datum = String(b.datum || "").slice(0, 10);
    if (!b._patientId || !datum || datum < todayIso) continue;
    out.push({ key: `b:${b._id}`, patientId: b._patientId, behandlungId: b._id, datum, zeit: b.zeit || "", titel: b.titel || "", ort: "", kurs: !!b.kursRef });
  }
  for (const p of patients || []) {
    const d = typeof p.data === "object" && p.data !== null ? p.data : {};
    for (const k of Array.isArray(d.kurstermine) ? d.kurstermine : []) {
      if (!k || !k.datum || k.datum < todayIso || withBehandlung.has(k.ref)) continue;
      out.push({ key: `k:${p.id}:${k.ref}`, patientId: p.id, behandlungId: null, datum: k.datum, zeit: k.uhrzeit || "", titel: k.behandlung || k.kurs || "", ort: k.ort || "", kurs: true });
    }
  }
  // Without a time last within the day
  const order = (t) => `${t.datum} ${t.zeit || "99:99"}`;
  return out.sort((a, b) => order(a).localeCompare(order(b)));
}

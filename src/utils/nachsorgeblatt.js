// ═══════════════════ Nachsorgeblatt ═══════════════════
//
// The sheet a patient takes home after the Behandlung. One text per kind of
// treatment (Botulinum, Dermalfiller); the app picks it from the Präparate of
// the session. A practice can replace either text in Praxis-Einstellungen →
// Nachsorgeblatt; its texts are stored plaintext in
// practice_data.nachsorgeblaetter = { botox?: html, filler?: html } (the
// doctor's own content, no patient data). Without an own text the standard
// one is used, in the practice's Anrede (Sie or Du).
//
// The standard texts follow the "Nachher" passages of the built-in
// Aufklärungsbögen (consentTemplates.js botox_v3, fillerTemplates.js
// filler_v1). They are medical content: changes go through the medical lead.
// Allowed markup is what RichTextField produces (p, strong, em, ul, ol, li).

export const NACHSORGEBLATT_TYPES = [
  { id: "botox", label: "Botulinum" },
  { id: "filler", label: "Dermalfiller" },
];

const STANDARD = {
  botox: {
    sie: {
      title: "Nach Ihrer Behandlung mit Botulinum",
      html: `<p><strong>In den ersten Stunden</strong></p>
<ul>
<li>Massieren oder reiben Sie die behandelten Stellen nicht, damit sich der Wirkstoff nicht auf andere Muskeln verteilt.</li>
<li>Verzichten Sie für etwa vier bis sechs Stunden auf körperlich anstrengende Tätigkeiten, die den Blutdruck stark erhöhen.</li>
<li>Kühlen ist erlaubt.</li>
<li>Make-up können Sie auftragen, sobald die Einstichstellen nicht mehr bluten.</li>
</ul>
<p><strong>Am Behandlungstag</strong></p>
<ul>
<li>Kein Sport.</li>
<li>Keine Gesichtsbehandlungen, keine Sauna und kein Solarium.</li>
</ul>
<p><strong>Was Sie erwarten können</strong></p>
<p>Kleine Rötungen, leichte Schwellungen oder blaue Flecken an den Einstichstellen sind möglich und klingen in der Regel nach wenigen Tagen ab. Die Wirkung setzt nach einigen Tagen ein und ist nach etwa zwei Wochen vollständig.</p>
<p><strong>Bitte melden Sie sich umgehend bei uns, wenn Sie Folgendes bemerken</strong></p>
<ul>
<li>Sehstörungen</li>
<li>Schluck-, Sprech- oder Atembeschwerden</li>
<li>eine ausgeprägte Muskelschwäche</li>
<li>Anzeichen einer Entzündung, zum Beispiel zunehmende Rötung, Schwellung, Überwärmung oder Schmerzen</li>
</ul>
<p>Bei Atemnot oder einer schweren allergischen Reaktion wählen Sie bitte sofort den Notruf 112.</p>`,
    },
    du: {
      title: "Nach Deiner Behandlung mit Botulinum",
      html: `<p><strong>In den ersten Stunden</strong></p>
<ul>
<li>Massiere oder reibe die behandelten Stellen nicht, damit sich der Wirkstoff nicht auf andere Muskeln verteilt.</li>
<li>Verzichte für etwa vier bis sechs Stunden auf körperlich anstrengende Tätigkeiten, die den Blutdruck stark erhöhen.</li>
<li>Kühlen ist erlaubt.</li>
<li>Make-up kannst Du auftragen, sobald die Einstichstellen nicht mehr bluten.</li>
</ul>
<p><strong>Am Behandlungstag</strong></p>
<ul>
<li>Kein Sport.</li>
<li>Keine Gesichtsbehandlungen, keine Sauna und kein Solarium.</li>
</ul>
<p><strong>Was Du erwarten kannst</strong></p>
<p>Kleine Rötungen, leichte Schwellungen oder blaue Flecken an den Einstichstellen sind möglich und klingen in der Regel nach wenigen Tagen ab. Die Wirkung setzt nach einigen Tagen ein und ist nach etwa zwei Wochen vollständig.</p>
<p><strong>Bitte melde Dich umgehend bei uns, wenn Du Folgendes bemerkst</strong></p>
<ul>
<li>Sehstörungen</li>
<li>Schluck-, Sprech- oder Atembeschwerden</li>
<li>eine ausgeprägte Muskelschwäche</li>
<li>Anzeichen einer Entzündung, zum Beispiel zunehmende Rötung, Schwellung, Überwärmung oder Schmerzen</li>
</ul>
<p>Bei Atemnot oder einer schweren allergischen Reaktion wähle bitte sofort den Notruf 112.</p>`,
    },
  },
  filler: {
    sie: {
      title: "Nach Ihrer Behandlung mit Dermalfillern",
      html: `<p><strong>Am Behandlungstag</strong></p>
<ul>
<li>Berühren oder massieren Sie die behandelten Stellen nicht, sofern Ihre Ärztin oder Ihr Arzt nichts anderes gesagt hat.</li>
<li>Kühlen Sie bei Schwellung vorsichtig.</li>
</ul>
<p><strong>In den ersten 24 Stunden</strong></p>
<ul>
<li>Kein Make-up auf den behandelten Stellen.</li>
</ul>
<p><strong>In den ersten 48 Stunden</strong></p>
<ul>
<li>Kein Sport, keine Sauna, kein Solarium und keine starke Hitze.</li>
<li>Kein Alkohol.</li>
</ul>
<p><strong>In der ersten Woche</strong></p>
<ul>
<li>Üben Sie keinen festen Druck auf die behandelte Region aus. Nach einer Behandlung von Wangen oder Lippen gilt das auch für Brillen, Masken und das Schlafen auf dem Gesicht.</li>
</ul>
<p><strong>In den ersten zwei Wochen</strong></p>
<ul>
<li>Planen Sie Zahnbehandlungen frühestens zwei Wochen nach der Behandlung.</li>
</ul>
<p><strong>Was Sie erwarten können</strong></p>
<p>Schwellungen, Rötungen, ein Spannungsgefühl und blaue Flecken sind in den ersten Tagen möglich und klingen in der Regel von selbst ab.</p>
<p><strong>Bitte melden Sie sich sofort bei uns, wenn Sie Folgendes bemerken</strong></p>
<ul>
<li>starke oder zunehmende Schmerzen</li>
<li>Blässe, eine dunkle oder netzartige Verfärbung der Haut</li>
<li>Blasenbildung</li>
<li>Sehstörungen</li>
</ul>
<p>Erreichen Sie uns nicht, wenden Sie sich bitte umgehend an eine Notaufnahme oder wählen Sie den Notruf 112. Nehmen Sie dieses Blatt mit.</p>`,
    },
    du: {
      title: "Nach Deiner Behandlung mit Dermalfillern",
      html: `<p><strong>Am Behandlungstag</strong></p>
<ul>
<li>Berühre oder massiere die behandelten Stellen nicht, sofern Deine Ärztin oder Dein Arzt nichts anderes gesagt hat.</li>
<li>Kühle bei Schwellung vorsichtig.</li>
</ul>
<p><strong>In den ersten 24 Stunden</strong></p>
<ul>
<li>Kein Make-up auf den behandelten Stellen.</li>
</ul>
<p><strong>In den ersten 48 Stunden</strong></p>
<ul>
<li>Kein Sport, keine Sauna, kein Solarium und keine starke Hitze.</li>
<li>Kein Alkohol.</li>
</ul>
<p><strong>In der ersten Woche</strong></p>
<ul>
<li>Übe keinen festen Druck auf die behandelte Region aus. Nach einer Behandlung von Wangen oder Lippen gilt das auch für Brillen, Masken und das Schlafen auf dem Gesicht.</li>
</ul>
<p><strong>In den ersten zwei Wochen</strong></p>
<ul>
<li>Plane Zahnbehandlungen frühestens zwei Wochen nach der Behandlung.</li>
</ul>
<p><strong>Was Du erwarten kannst</strong></p>
<p>Schwellungen, Rötungen, ein Spannungsgefühl und blaue Flecken sind in den ersten Tagen möglich und klingen in der Regel von selbst ab.</p>
<p><strong>Bitte melde Dich sofort bei uns, wenn Du Folgendes bemerkst</strong></p>
<ul>
<li>starke oder zunehmende Schmerzen</li>
<li>Blässe, eine dunkle oder netzartige Verfärbung der Haut</li>
<li>Blasenbildung</li>
<li>Sehstörungen</li>
</ul>
<p>Erreichst Du uns nicht, wende Dich bitte umgehend an eine Notaufnahme oder wähle den Notruf 112. Nimm dieses Blatt mit.</p>`,
    },
  },
};

const anredeOf = (practice) => (practice?.patientAnrede === "du" ? "du" : "sie");
const isType = (type) => NACHSORGEBLATT_TYPES.some((t) => t.id === type);
const hasText = (html) => typeof html === "string" && html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;

/** Standard text of a sheet in the practice's Anrede: { title, html } */
export function standardNachsorgeblatt(type, practice) {
  return STANDARD[isType(type) ? type : "botox"][anredeOf(practice)];
}

/** The sheet as it is handed out: the practice's own text where it has one, else the standard text. */
export function nachsorgeblatt(type, practice) {
  const t = isType(type) ? type : "botox";
  const std = standardNachsorgeblatt(t, practice);
  const own = practice?.nachsorgeblaetter?.[t];
  return hasText(own) ? { type: t, title: std.title, html: own, own: true } : { type: t, title: std.title, html: std.html, own: false };
}

/**
 * Which sheets fit a Behandlung: "filler" when one of its Präparate is saved as Dermalfiller in
 * the practice's list, "botox" for every other Präparat. A session with both gets both.
 * @param praeparate  [{ name }] of the session
 */
export function nachsorgeblattTypes(praeparate, practice) {
  const fillerNames = new Set((practice?.praeparate || []).filter((s) => s.typ === "filler" && s.name).map((s) => s.name.trim().toLowerCase()));
  const named = (praeparate || []).filter((p) => p && (p.name || "").trim());
  if (named.length === 0) return ["botox"];
  const kinds = new Set(named.map((p) => (fillerNames.has(p.name.trim().toLowerCase()) ? "filler" : "botox")));
  return NACHSORGEBLATT_TYPES.map((t) => t.id).filter((id) => kinds.has(id));
}

// The editor hands the text back with its own whitespace; that is not a change
const norm = (html) => String(html || "").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();

/** Is this text the standard one (in either Anrede)? Then nothing needs to be saved for it. */
export function isStandardNachsorgeblatt(type, html) {
  const t = isType(type) ? type : "botox";
  return norm(html) === norm(STANDARD[t].sie.html) || norm(html) === norm(STANDARD[t].du.html);
}

/**
 * What is saved in the settings: only texts a practice really wrote. An emptied field and an
 * untouched standard text both mean "use the standard text", so later changes to it still arrive.
 */
export function cleanNachsorgeblaetter(value) {
  const out = {};
  for (const { id } of NACHSORGEBLATT_TYPES) if (hasText(value?.[id]) && !isStandardNachsorgeblatt(id, value[id])) out[id] = value[id];
  return Object.keys(out).length ? out : undefined;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** "Bei Fragen …" line with the practice's phone and e-mail, as on the Behandlungsdokumentation */
export function nachsorgeKontakt(practice, fmtPhone = (p) => p) {
  const du = anredeOf(practice) === "du";
  const phone = (practice?.phone || "").trim();
  const email = (practice?.email || "").trim();
  const lead = du ? "Bei Fragen zu Deiner Behandlung erreichst Du uns" : "Bei Fragen zu Ihrer Behandlung erreichen Sie uns";
  if (!phone && !email) return `${lead} jederzeit.`;
  return `${lead} unter ${[phone ? fmtPhone(phone) : "", email].filter(Boolean).join(" oder ")}.`;
}

/**
 * Standalone HTML page of one or more sheets, for the print dialog. `sheets` come from
 * nachsorgeblatt() and their html must already be sanitized (sanitizeConsentHtml); every
 * other value is escaped here.
 */
export function nachsorgeblattPrintHtml({ sheets, practice, datum, kontakt }) {
  const head = [practice?.name, practice?.address1, practice?.address2].map((s) => (s || "").trim()).filter(Boolean);
  const pages = sheets.map((s) => `<section class="sheet">
<header>${head.map((line, i) => `<div class="${i === 0 ? "name" : "addr"}">${esc(line)}</div>`).join("")}</header>
<h1>${esc(s.title)}</h1>
${datum ? `<p class="datum">Behandlung am ${esc(datum)}</p>` : ""}
<div class="body">${s.html}</div>
<footer>${esc(kontakt)}</footer>
</section>`).join("");
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Nachsorgeblatt</title><style>
@page{size:A4;margin:18mm 18mm 16mm 18mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:10.5pt;line-height:1.4;color:#111}
.sheet{break-after:page}
.sheet:last-child{break-after:auto}
header{margin-bottom:9mm}
header .name{font-weight:600;font-size:12pt}
header .addr{color:#444;font-size:10pt}
h1{font-size:17pt;margin:0 0 2mm}
.datum{color:#555;margin:0 0 5mm}
.body p{margin:0 0 2.5mm}
.body p strong:only-child{display:inline-block;margin-top:3mm}
.body ul,.body ol{margin:0 0 3mm;padding-left:5.5mm}
.body li{margin-bottom:1mm}
footer{margin-top:6mm;padding-top:3.5mm;break-inside:avoid;border-top:.5pt solid #bbb;font-size:10pt;color:#444}
@media screen{body{background:#f3f4f6}.sheet{background:#fff;max-width:210mm;margin:8mm auto;padding:18mm}}
</style></head><body>${pages}</body></html>`;
}

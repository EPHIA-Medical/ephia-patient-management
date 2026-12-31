import { test } from "node:test";
import assert from "node:assert/strict";
import { NACHSORGEBLATT_TYPES, standardNachsorgeblatt, nachsorgeblatt, nachsorgeblattTypes, cleanNachsorgeblaetter, nachsorgeKontakt, nachsorgeblattPrintHtml } from "../src/utils/nachsorgeblatt.js";

const practice = { name: "Praxis Beispiel", address1: "Musterstraße 1", address2: "10115 Berlin", phone: "030 000000", email: "praxis@example.com",
  praeparate: [{ name: "Fillerpräparat", typ: "filler" }, { name: "Botulinumpräparat", typ: "botox" }] };

test("there is a standard text for every sheet, in Sie and in Du", () => {
  for (const { id } of NACHSORGEBLATT_TYPES) {
    const sie = standardNachsorgeblatt(id, {});
    const du = standardNachsorgeblatt(id, { patientAnrede: "du" });
    assert.ok(sie.title && sie.html.includes("<li>") && du.title && du.html.includes("<li>"), id);
    assert.match(sie.title, /Ihrer/);
    assert.match(du.title, /Deiner/);
    assert.doesNotMatch(du.html, /\b(Sie|Ihre[rnm]?)\b/, `${id}: Du text must not address with Sie`);
    assert.doesNotMatch(sie.html, /\b(Du|Deine[rnm]?|Dich)\b/, `${id}: Sie text must not address with Du`);
    // only what the rich text field can hold
    assert.deepEqual([...new Set(sie.html.match(/<\/?([a-z0-9]+)/g).map((t) => t.replace(/[</]/g, "")))].sort(), ["li", "p", "strong", "ul"]);
  }
});

test("the practice's own text replaces the standard one, an empty one does not", () => {
  assert.equal(nachsorgeblatt("botox", practice).own, false);
  const own = nachsorgeblatt("botox", { ...practice, nachsorgeblaetter: { botox: "<p>Eigener Text</p>" } });
  assert.equal(own.own, true);
  assert.equal(own.html, "<p>Eigener Text</p>");
  assert.match(own.title, /Botulinum/);
  assert.equal(nachsorgeblatt("filler", { ...practice, nachsorgeblaetter: { botox: "<p>Eigener Text</p>" } }).own, false);
  for (const empty of ["", "<p></p>", "<p><br></p>", "<p>&nbsp;</p>", null]) {
    assert.equal(nachsorgeblatt("botox", { ...practice, nachsorgeblaetter: { botox: empty } }).own, false, String(empty));
  }
  assert.equal(nachsorgeblatt("unbekannt", practice).type, "botox");
});

test("the sheet follows the Präparate of the session", () => {
  assert.deepEqual(nachsorgeblattTypes([{ name: "Botulinumpräparat" }], practice), ["botox"]);
  assert.deepEqual(nachsorgeblattTypes([{ name: " fillerpräparat " }], practice), ["filler"]);
  assert.deepEqual(nachsorgeblattTypes([{ name: "Fillerpräparat" }, { name: "Botulinumpräparat" }], practice), ["botox", "filler"]);
  assert.deepEqual(nachsorgeblattTypes([{ name: "Unbekanntes Präparat" }], practice), ["botox"]);
  assert.deepEqual(nachsorgeblattTypes([], practice), ["botox"]);
  assert.deepEqual(nachsorgeblattTypes([{ name: "" }], {}), ["botox"]);
});

test("only texts with content are saved", () => {
  assert.deepEqual(cleanNachsorgeblaetter({ botox: "<p>A</p>", filler: "<p><br></p>" }), { botox: "<p>A</p>" });
  assert.equal(cleanNachsorgeblaetter({ botox: "", filler: "" }), undefined);
  assert.equal(cleanNachsorgeblaetter(undefined), undefined);
  assert.deepEqual(cleanNachsorgeblaetter({ botox: "<p>A</p>", fremd: "<p>X</p>" }), { botox: "<p>A</p>" });
  // an untouched standard text, also after the editor reflowed its whitespace, is not an own text
  const std = standardNachsorgeblatt("filler", {}).html;
  assert.equal(cleanNachsorgeblaetter({ filler: std }), undefined);
  assert.equal(cleanNachsorgeblaetter({ filler: std.replace(/>\n</g, "><") }), undefined);
  assert.equal(cleanNachsorgeblaetter({ filler: standardNachsorgeblatt("filler", { patientAnrede: "du" }).html }), undefined);
  assert.deepEqual(Object.keys(cleanNachsorgeblaetter({ filler: std.replace("Kein Alkohol.", "Kein Alkohol und kein Nikotin.") })), ["filler"]);
});

test("the contact line names what the practice has", () => {
  assert.equal(nachsorgeKontakt(practice), "Bei Fragen zu Ihrer Behandlung erreichen Sie uns unter 030 000000 oder praxis@example.com.");
  assert.equal(nachsorgeKontakt({ patientAnrede: "du", email: "praxis@example.com" }), "Bei Fragen zu Deiner Behandlung erreichst Du uns unter praxis@example.com.");
  assert.equal(nachsorgeKontakt({}), "Bei Fragen zu Ihrer Behandlung erreichen Sie uns jederzeit.");
});

test("the print page escapes everything but the sheet text", () => {
  const html = nachsorgeblattPrintHtml({
    sheets: [nachsorgeblatt("botox", practice), nachsorgeblatt("filler", practice)],
    practice: { ...practice, name: 'Praxis <script>alert(1)</script> & "Co"' },
    datum: "31.12.2026",
    kontakt: "Kontakt <b>x</b>",
  });
  assert.equal(html.includes("<script>"), false);
  assert.ok(html.includes("Praxis &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Co&quot;"));
  assert.ok(html.includes("Kontakt &lt;b&gt;x&lt;/b&gt;"));
  assert.ok(html.includes("Behandlung am 31.12.2026"));
  assert.equal(html.split('<section class="sheet">').length - 1, 2);
  assert.ok(html.includes("<li>Kühlen ist erlaubt.</li>"));
});

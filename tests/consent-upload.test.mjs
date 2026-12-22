import { register } from "node:module";
register("./_resolve-hooks.mjs", import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";

const { detectCorners, straighten, evenLight, outputSize, isUsableQuad, defaultCorners } = await import("../src/utils/docScan.js");
const { photoIdsOf } = await import("../src/utils/docHistory.js");
const { criticalFindings, CRITICAL_CATEGORIES } = await import("../src/utils/criticalFindings.js");

const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} is not within ${d} of ${b}`);

// Paints a white quad on a dark table; `shade` darkens the paper towards the right
function photo(w, h, quad, { shade = 0 } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x, y) => quad.every((p, i) => { const n = quad[(i + 1) % 4]; return (n.x - p.x) * (y - p.y) - (n.y - p.y) * (x - p.x) >= 0; });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = inside(x, y) ? 235 - shade * (x / w) : 0;
    data.set(v ? [v, v, v, 255] : [120, 80, 45, 255], (y * w + x) * 4);
  }
  return { data, width: w, height: h };
}
const quad = [{ x: 50, y: 30 }, { x: 190, y: 45 }, { x: 205, y: 270 }, { x: 35, y: 255 }];

test("finds a tilted sheet on a table", () => {
  const found = detectCorners(photo(240, 320, quad));
  found.forEach((p, i) => { near(p.x, quad[i].x, 4); near(p.y, quad[i].y, 4); });
});

test("reports nothing when there is no sheet", () => {
  assert.equal(detectCorners(photo(240, 320, [{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 40 }, { x: 10, y: 40 }])), null);
  assert.equal(detectCorners({ data: new Uint8ClampedArray(100 * 100 * 4).fill(90), width: 100, height: 100 }), null);
});

test("straightening fills the page with the sheet", () => {
  const out = straighten(photo(240, 320, quad), quad);
  near(out.height / out.width, 297 / 210, 0.02);
  for (const [x, y] of [[4, 4], [out.width - 5, 4], [4, out.height - 5], [out.width - 5, out.height - 5]]) {
    assert.ok(out.data[(y * out.width + x) * 4] > 200, `corner ${x},${y} shows the table`);
  }
});

test("shadows go, ink stays", () => {
  const img = photo(400, 560, defaultCorners(400, 560, 0), { shade: 110 });
  for (let x = 100; x < 300; x++) for (let y = 300; y < 303; y++) img.data.set([30, 40, 110, 255], (y * 400 + x) * 4);
  const out = evenLight(img);
  const at = (x, y) => [...out.data.slice((y * 400 + x) * 4, (y * 400 + x) * 4 + 3)];
  assert.ok(Math.min(...at(20, 100), ...at(380, 100)) > 240);
  const [r, , b] = at(200, 301);
  assert.ok(r < 80 && b > r + 60, "blue ink stays blue");
});

test("page size is limited and crossed corners are refused", () => {
  const { width, height } = outputSize(defaultCorners(3000, 4200, 0));
  assert.ok(height <= 2339 && width < height);
  assert.equal(isUsableQuad([quad[1], quad[0], quad[2], quad[3]]), false);
});

test("backup covers the parts of an uploaded form", () => {
  assert.deepEqual(photoIdsOf({ consentUpload: { files: [{ parts: ["a", "b"] }, { parts: ["c"] }] } }), ["a", "b", "c"]);
});

test("findings ticked at the upload show up in the red note", () => {
  const entries = CRITICAL_CATEGORIES.map((c) => ({ questionId: `upload_${c.key}`, questionLabel: c.label, detailText: "" }));
  assert.deepEqual(criticalFindings(entries).map((f) => f.key), CRITICAL_CATEGORIES.map((c) => c.key));
});

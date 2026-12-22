// Document scanning without a library: finds the sheet in a photo, straightens it and
// evens out the lighting. Works on plain ImageData-like objects { data, width, height },
// so nothing leaves the device and the code runs in tests without a browser.
// Corners are always [topLeft, topRight, bottomRight, bottomLeft] as { x, y }.

const A4 = 297 / 210;
const MAX_EDGE = 2339; // A4 at 200 dpi

export const defaultCorners = (w, h, inset = 0.06) => {
  const dx = w * inset, dy = h * inset;
  return [{ x: dx, y: dy }, { x: w - dx, y: dy }, { x: w - dx, y: h - dy }, { x: dx, y: h - dy }];
};

const cross = (a, b, c) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
/** Convex and not mirrored; anything else cannot be straightened. */
export const isUsableQuad = (q) => q.every((p, i) => cross(p, q[(i + 1) % 4], q[(i + 2) % 4]) > 0);
const quadArea = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sumB = 0, best = -1, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const diff = sumB / wB - (sum - sumB) / wF;
    const between = wB * wF * diff * diff;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

/**
 * Corners of the largest bright, colourless area (the sheet), or null if nothing in the
 * picture looks like one. Expects a small picture (about 240 px); scale the result up.
 */
export function detectCorners({ data, width: w, height: h }) {
  const n = w * h;
  const score = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    // The darkest channel separates white paper from wood and skin better than brightness
    const v = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    score[i] = v; hist[v]++;
  }
  const t = otsu(hist, n);
  // Eroded once, so thin bright lines do not connect the sheet with its surroundings
  const on = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (score[i] > t && score[i - 1] > t && score[i + 1] > t && score[i - w] > t && score[i + w] > t) on[i] = 1;
  }
  let best = null;
  const stack = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (on[s] !== 1) continue;
    let top = 0, area = 0;
    let tl = s, tr = s, br = s, bl = s;
    const sum = (i) => (i % w) + Math.floor(i / w), diff = (i) => (i % w) - Math.floor(i / w);
    stack[top++] = s; on[s] = 2;
    while (top) {
      const i = stack[--top];
      area++;
      if (sum(i) < sum(tl)) tl = i;
      if (sum(i) > sum(br)) br = i;
      if (diff(i) > diff(tr)) tr = i;
      if (diff(i) < diff(bl)) bl = i;
      // The outermost pixels are never set, so neighbours stay inside the picture
      for (const j of [i - 1, i + 1, i - w, i + w]) if (on[j] === 1) { on[j] = 2; stack[top++] = j; }
    }
    if (!best || area > best.area) best = { area, corners: [tl, tr, br, bl] };
  }
  if (!best) return null;
  const quad = best.corners.map((i) => ({ x: i % w, y: Math.floor(i / w) }));
  const area = quadArea(quad);
  // Too small, or the bright area does not fill its own corners: not a sheet
  if (area < n * 0.15 || best.area < area * 0.6 || !isUsableQuad(quad)) return null;
  return quad;
}

// Homography that maps the output rectangle (0..w, 0..h) onto the quad
function rectToQuad([p0, p1, p2, p3], w, h) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  return [(p1.x - p0.x + g * p1.x) / w, (p3.x - p0.x + k * p3.x) / h, p0.x, (p1.y - p0.y + g * p1.y) / w, (p3.y - p0.y + k * p3.y) / h, p0.y, g / w, k / h];
}

/** Size of the straightened page; snapped to A4 when it is close to it. */
export function outputSize([a, b, c, d]) {
  const len = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  let w = Math.max(len(a, b), len(d, c)), h = Math.max(len(a, d), len(b, c));
  if (Math.abs(h / w / A4 - 1) < 0.15) h = w * A4;
  else if (Math.abs(w / h / A4 - 1) < 0.15) w = h * A4;
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function straighten({ data, width: sw, height: sh }, corners) {
  const { width, height } = outputSize(corners);
  const [a, b, c, d, e, f, g, k] = rectToQuad(corners, width, height);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = x + 0.5, v = y + 0.5, z = g * u + k * v + 1;
    const px = Math.min(sw - 1.001, Math.max(0, (a * u + b * v + c) / z - 0.5));
    const py = Math.min(sh - 1.001, Math.max(0, (d * u + e * v + f) / z - 0.5));
    const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
    const i = (y0 * sw + x0) * 4, down = sw * 4, o = (y * width + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      const upper = data[i + ch] * (1 - fx) + data[i + 4 + ch] * fx;
      const lower = data[i + down + ch] * (1 - fx) + data[i + down + 4 + ch] * fx;
      out[o + ch] = upper * (1 - fy) + lower * fy;
    }
    out[o + 3] = 255;
  }
  return { data: out, width, height };
}

/**
 * Removes shadows: every area is brightened until its paper is white. Colours stay
 * (blue ink, coloured markings), nothing is turned into pure black and white.
 */
export function evenLight({ data, width: w, height: h }) {
  const cell = Math.max(16, Math.round(Math.max(w, h) / 32));
  const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
  const paper = [0, 1, 2].map(() => new Float32Array(cols * rows));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let count = 0;
    for (let y = r * cell; y < Math.min(h, (r + 1) * cell); y += 2) for (let x = c * cell; x < Math.min(w, (c + 1) * cell); x += 2) {
      const i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) hist[ch][data[i + ch]]++;
      count++;
    }
    for (let ch = 0; ch < 3; ch++) {
      let left = count * 0.15, v = 255;
      while (v > 0 && (left -= hist[ch][v]) > 0) v--;
      paper[ch][r * cols + c] = v;
    }
  }
  const out = new Uint8ClampedArray(data.length);
  const smooth = paper.map((p) => {
    // Dark areas (logo, photo) are not shadow: keep them from being washed out
    const sorted = Float32Array.from(p).sort();
    const floor = sorted[Math.floor(sorted.length * 0.8)] * 0.55;
    return p.map((_, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      let s = 0, m = 0;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) { s += p[y * cols + x]; m++; }
      return Math.max(40, floor, s / m);
    });
  });
  for (let y = 0; y < h; y++) {
    const gy = Math.min(rows - 1, Math.max(0, y / cell - 0.5)), r0 = gy | 0, r1 = Math.min(rows - 1, r0 + 1), fy = gy - r0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(cols - 1, Math.max(0, x / cell - 0.5)), c0 = gx | 0, c1 = Math.min(cols - 1, c0 + 1), fx = gx - c0;
      const i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const p = smooth[ch];
        const bg = (p[r0 * cols + c0] * (1 - fx) + p[r0 * cols + c1] * fx) * (1 - fy) + (p[r1 * cols + c0] * (1 - fx) + p[r1 * cols + c1] * fx) * fy;
        out[i + ch] = (data[i + ch] * 255 * 1.04) / bg;
      }
      out[i + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

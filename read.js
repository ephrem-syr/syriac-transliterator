/* Serto OCR in the browser.
   Splits a page (or the part of it the reader marked) into lines, the same way ocr/cut_review.py does,
   and reads each line with one of the two Kraken models exported by ocr/export_web.py (ONNX, run by onnxruntime-web).
   Images are kept as {w, h, d: Uint8ClampedArray} of grey values, 0 = black. */
(() => {
'use strict';

// ---------- image helpers (resampling follows Pillow, so lines look like the ones the models were trained on) ----------
const FILTERS = {
  box: [0.5, x => (x > -0.5 && x <= 0.5 ? 1 : 0)],
  bilinear: [1, x => { x = Math.abs(x); return x < 1 ? 1 - x : 0; }],
  lanczos: [3, x => {
    if (x <= -3 || x >= 3) return 0;
    const s = v => (v === 0 ? 1 : Math.sin(Math.PI * v) / (Math.PI * v));
    return s(x) * s(x / 3);
  }],
};
function coeffs(inSize, outSize, filter) {
  const [sup, f] = FILTERS[filter];
  const scale = inSize / outSize, fs = Math.max(scale, 1), support = sup * fs, ss = 1 / fs;
  const out = [];
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    let xmin = Math.trunc(center - support + 0.5); if (xmin < 0) xmin = 0;
    let xmax = Math.trunc(center + support + 0.5); if (xmax > inSize) xmax = inSize;
    const k = []; let ww = 0;
    for (let x = xmin; x < xmax; x++) { const w = f((x - center + 0.5) * ss); k.push(w); ww += w; }
    if (ww) for (let i = 0; i < k.length; i++) k[i] /= ww;
    out.push([xmin, k]);
  }
  return out;
}
function resize(g, ow, oh, filter = 'lanczos') {
  let { w, h, d } = g;
  if (ow !== w) {           // horizontal pass first, as Pillow does
    const c = coeffs(w, ow, filter), o = new Uint8ClampedArray(ow * h);
    for (let y = 0; y < h; y++) {
      const r = y * w;
      for (let x = 0; x < ow; x++) {
        const [x0, k] = c[x]; let s = 0;
        for (let i = 0; i < k.length; i++) s += d[r + x0 + i] * k[i];
        o[y * ow + x] = Math.round(s);
      }
    }
    d = o; w = ow;
  }
  if (oh !== h) {
    const c = coeffs(h, oh, filter), o = new Uint8ClampedArray(w * oh);
    for (let y = 0; y < oh; y++) {
      const [y0, k] = c[y];
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let i = 0; i < k.length; i++) s += d[(y0 + i) * w + x] * k[i];
        o[y * w + x] = Math.round(s);
      }
    }
    d = o; h = oh;
  }
  return { w, h, d };
}
function crop(g, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
  x1 = Math.min(g.w, Math.round(x1)); y1 = Math.min(g.h, Math.round(y1));
  const w = x1 - x0, h = y1 - y0, d = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) d.set(g.d.subarray((y0 + y) * g.w + x0, (y0 + y) * g.w + x1), y * w);
  return { w, h, d };
}
function fromImageData(im) {      // Pillow's grey: (299 R + 587 G + 114 B) / 1000, on white where transparent
  const n = im.width * im.height, d = new Uint8ClampedArray(n), s = im.data;
  for (let i = 0; i < n; i++) {
    const a = s[4 * i + 3] / 255, wht = 255 * (1 - a);
    const r = s[4 * i] * a + wht, gg = s[4 * i + 1] * a + wht, b = s[4 * i + 2] * a + wht;
    d[i] = (r * 19595 + gg * 38470 + b * 7471 + 0x8000) >> 16;
  }
  return { w: im.width, h: im.height, d };
}
function toCanvas(g, cv = document.createElement('canvas')) {
  cv.width = g.w; cv.height = g.h;
  const ctx = cv.getContext('2d'), im = ctx.createImageData(g.w, g.h);
  for (let i = 0; i < g.w * g.h; i++) { const v = g.d[i]; im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = v; im.data[4 * i + 3] = 255; }
  ctx.putImageData(im, 0, 0);
  return cv;
}

// separable filters with the edge pixels repeated
function sep(g, fn) {
  const { w, h, d } = g, t = new Float32Array(w * h), o = new Float32Array(w * h), row = new Float32Array(Math.max(w, h));
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) row[x] = d[y * w + x]; fn(row, w, (x, v) => { t[y * w + x] = v; }); }
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) row[y] = t[y * w + x]; fn(row, h, (y, v) => { o[y * w + x] = v; }); }
  return { w, h, d: o };
}
const maxFilter = (g, r) => sep(g, (a, n, put) => {
  for (let i = 0; i < n; i++) { let m = -1; for (let j = i - r; j <= i + r; j++) { const v = a[Math.min(n - 1, Math.max(0, j))]; if (v > m) m = v; } put(i, m); }
});
function gauss(g, sigma) {
  const r = Math.ceil(3 * sigma), k = []; let s = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * sigma * sigma)); k.push(v); s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return sep(g, (a, n, put) => {
    for (let i = 0; i < n; i++) { let v = 0; for (let j = -r; j <= r; j++) v += a[Math.min(n - 1, Math.max(0, i + j))] * k[j + r]; put(i, v); }
  });
}
const toU8 = g => ({ w: g.w, h: g.h, d: Uint8ClampedArray.from(g.d, Math.round) });

// even out grey paper: divide by the paper brightness around each spot
function flat(g) {
  const s = resize(toU8(gauss(maxFilter(resize(g, Math.max(1, g.w >> 3), Math.max(1, g.h >> 3), 'box'), 4), 10)), g.w, g.h, 'bilinear');
  const d = new Uint8ClampedArray(g.w * g.h);
  for (let i = 0; i < d.length; i++) d[i] = Math.round(g.d[i] / Math.max(s.d[i], 1) * 255);
  return { w: g.w, h: g.h, d };
}

// turn the image by a degrees counter-clockwise around its centre, white outside
function rotate(g, a) {
  if (!a) return g;
  const { w, h, d } = g, o = new Uint8ClampedArray(w * h), c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, sx = cx + dx * c - dy * s - 0.5, sy = cy + dx * s + dy * c - 0.5;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    const px = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? 255 : d[yy * w + xx]);
    o[y * w + x] = Math.round((px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx) * (1 - fy) + (px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx) * fy);
  }
  return { w, h, d: o };
}
// the tilt (−2°…2°) that gives the sharpest rows of ink
function tilt(g) {
  const { w, h, d } = g, xs = [], ys = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x] < 130) { xs.push(x - w / 2); ys.push(y - h / 2); }
  let best = 0, bv = -1;
  for (let i = -20; i <= 20; i++) {
    const a = i / 10 * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), p = new Float64Array(h);
    for (let j = 0; j < xs.length; j++) { const y = Math.round(h / 2 - xs[j] * s + ys[j] * c); if (y >= 0 && y < h) p[y]++; }
    let m = 0; for (const v of p) m += v; m /= h; let v = 0; for (const q of p) v += (q - m) ** 2;
    if (v > bv) { bv = v; best = i / 10; }
  }
  return best;
}

// ---------- peaks, as scipy.signal.find_peaks ----------
function localMaxima(x) {
  const pk = []; let i = 1;
  while (i < x.length - 1) {
    if (x[i - 1] < x[i]) {
      let j = i + 1; while (j < x.length - 1 && x[j] === x[i]) j++;
      if (x[j] < x[i]) { pk.push((i + j - 1) >> 1); i = j; continue; }
    }
    i++;
  }
  return pk;
}
function prominence(x, p) {
  let l = x[p], i = p; while (i > 0 && x[i - 1] <= x[p]) { i--; if (x[i] < l) l = x[i]; }
  let r = x[p], j = p; while (j < x.length - 1 && x[j + 1] <= x[p]) { j++; if (x[j] < r) r = x[j]; }
  return x[p] - Math.max(l, r);
}
function findPeaks(x, { height = -Infinity, distance = 1, prom = 0 } = {}) {
  let pk = localMaxima(x).filter(p => x[p] >= height && (!prom || prominence(x, p) >= prom));
  if (distance > 1) {
    const keep = new Set(pk), order = [...pk].sort((a, b) => x[b] - x[a] || a - b);
    for (const p of order) if (keep.has(p)) for (const q of pk) if (q !== p && Math.abs(q - p) < distance && keep.has(q) && x[q] <= x[p]) keep.delete(q);
    pk = pk.filter(p => keep.has(p));
  }
  return pk;
}
function percentile(a, q) {
  const s = Float64Array.from(a).sort(), i = (s.length - 1) * q / 100, lo = Math.floor(i);
  return lo + 1 < s.length ? s[lo] + (s[lo + 1] - s[lo]) * (i - lo) : s[lo];
}
function rowProfile(g) {
  const p = new Float64Array(g.h), o = new Float64Array(g.h);
  for (let y = 0; y < g.h; y++) { let n = 0; for (let x = 0; x < g.w; x++) if (g.d[y * g.w + x] < 130) n++; p[y] = n; }
  for (let y = 0; y < g.h; y++) { let s = 0; for (let j = y - 3; j <= y + 3; j++) if (j >= 0 && j < g.h) s += p[j]; o[y] = s / 7; }
  return o;
}
// line spacing: the first strong repeat of the ink profile
function pitch(p) {
  const n = p.length; let m = 0; for (const v of p) m += v; m /= n;
  const z = Array.from(p, v => v - m), ac = new Float64Array(n >> 1);
  for (let k = 0; k < ac.length; k++) { let s = 0; for (let i = 0; i + k < n; i++) s += z[i] * z[i + k]; ac[k] = s; }
  if (!(ac[0] > 0)) return null;
  for (let k = ac.length - 1; k >= 0; k--) ac[k] /= ac[0];
  const pk = findPeaks(ac, { prom: 0.1 }).filter(k => k >= 20);
  if (!pk.length) return null;
  const best = Math.max(...pk.map(k => ac[k]));
  return pk.find(k => ac[k] >= 0.75 * best);
}

// ---------- cut a block of text into line images ----------
function cutLines(g) {
  g = flat(g);
  let p = rowProfile(g), d = pitch(p);
  if (!d) return { lines: [], tilt: 0, pitch: 0 };
  let f = 1;   // how much the block was shrunk, to give line positions in the caller's pixels
  if (d > 220) { f = 160 / d; g = resize(g, Math.round(g.w * f), Math.round(g.h * f)); p = rowProfile(g); d = pitch(p) || 160; }
  const a = tilt(g); g = rotate(g, a); p = rowProfile(g); d = pitch(p) || d;
  const pk = findPeaks(p, { distance: Math.trunc(0.6 * d), height: 0.2 * percentile(p, 98) });
  // the profile peak sits on the baseline; the middle of the letters is about d/5 higher
  const mid = pk.map(x => x - 0.2 * d), lines = [];
  for (let i = 0; i < pk.length; i++) {
    const c0 = Math.trunc(Math.max(0, mid[i] - 0.85 * d)), c1 = Math.trunc(Math.min(g.h, mid[i] + 0.85 * d));
    const A = crop(g, 0, c0, g.w, c1), { w, h } = A, D = A.d;
    // ink pieces (4-connected, grey < 175): keep those whose centre is nearest this line
    const lab = new Int32Array(w * h), sumY = [0], cnt = [0], stack = []; let nl = 0;
    for (let s = 0; s < w * h; s++) {
      if (D[s] >= 175 || lab[s]) continue;
      nl++; sumY.push(0); cnt.push(0); lab[s] = nl; stack.push(s);
      while (stack.length) {
        const q = stack.pop(), y = (q / w) | 0, x = q - y * w; sumY[nl] += y; cnt[nl]++;
        for (const r of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1])
          if (r >= 0 && !lab[r] && D[r] < 175) { lab[r] = nl; stack.push(r); }
      }
    }
    const keep = new Uint8Array(nl + 1);
    for (let j = 1; j <= nl; j++) {
      const cy = sumY[j] / cnt[j] + c0, me = Math.abs(cy - mid[i]);
      let other = 1e9; mid.forEach((x, k) => { if (k !== i) other = Math.min(other, Math.abs(cy - x)); });
      keep[j] = me <= other && me < 0.62 * d ? 1 : 0;
    }
    let drop = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) if (lab[s] && !keep[lab[s]]) drop[s] = 1;
    for (let it = 0; it < 2; it++) {
      const nd = drop.slice();
      for (let s = 0; s < w * h; s++) if (drop[s]) { const y = (s / w) | 0, x = s - y * w; if (x > 0) nd[s - 1] = 1; if (x < w - 1) nd[s + 1] = 1; if (y > 0) nd[s - w] = 1; if (y < h - 1) nd[s + w] = 1; }
      drop = nd;
    }
    for (let s = 0; s < w * h; s++) if (drop[s]) D[s] = 255;
    let r0 = -1, r1 = -1, ink = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (D[y * w + x] < 175) { if (r0 < 0) r0 = y; r1 = y; ink++; }
    if (r0 < 0 || ink < 0.02 * d * d) continue;
    let L = crop(A, 0, Math.max(0, r0 - 6), w, r1 + 7);
    let m0 = -1, m1 = -1;
    for (let x = 0; x < L.w; x++) { let n = 0; for (let y = 0; y < L.h; y++) if (L.d[y * L.w + x] < 130) n++; if (n > 1) { if (m0 < 0) m0 = x; m1 = x; } }
    if (m0 < 0) continue;
    L = crop(L, Math.max(0, m0 - 10), 0, Math.min(L.w, m1 + 10), L.h);
    if (L.h > 110) L = resize(L, Math.trunc(L.w * 110 / L.h), 110);
    L.y = mid[i] / f;   // middle of the letters, in the block's own pixels
    lines.push(L);
  }
  return { lines, tilt: a, pitch: d / f };
}

// ---------- reading a line ----------
const MODELS = { scans: 'models/serto_ocr.onnx', signs: 'models/serto_ocr_signs.onnx' };
const sessions = {}; let labels = null;
async function model(name) {
  if (!labels) labels = await (await fetch('models/labels.json?v=1')).json();
  if (!sessions[name]) {
    ort.env.wasm.numThreads = 1;
    sessions[name] = ort.InferenceSession.create(MODELS[name] + '?v=1', { executionProviders: ['wasm'] });
  }
  return { session: await sessions[name], labels: labels[name === 'scans' ? 'serto_ocr' : 'serto_ocr_signs'] };
}
function lineTensor(L) {
  // as Kraken: height 120 (Lanczos), 16 px of white each side, ink = 1
  const r = resize(L, Math.max(1, Math.trunc(L.w * 120 / L.h)), 120), W = r.w + 32, x = new Float32Array(120 * W).fill(1);
  for (let y = 0; y < 120; y++) for (let i = 0; i < r.w; i++) x[y * W + 16 + i] = r.d[y * r.w + i] / 255;
  let mx = 0; for (const v of x) if (v > mx) mx = v;
  for (let i = 0; i < x.length; i++) x[i] = mx - x[i];
  return new ort.Tensor('float32', x, [1, 1, 120, W]);
}
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '<': '>', '>': '<' };
function logical(v) {
  // the model reads left to right; turn that into Syriac order, keeping numbers and Latin as they are
  const t = [...v].reverse(), out = [];
  for (let i = 0; i < t.length;) {
    if (/[0-9A-Za-z]/.test(t[i])) { let j = i; while (j < t.length && /[0-9A-Za-z.,]/.test(t[j])) j++; out.push(...t.slice(i, j).reverse()); i = j; }
    else { out.push(MIRROR[t[i]] || t[i]); i++; }
  }
  return out.join('');
}
function tidy(t) {
  t = t.replace(/\u0742/g, '\u0323');                 // softening dot written as the plain dot below
  if (!t.includes(')')) t = t.replace(/\(/g, 'ܐ');    // a slanted Alaph is often read as a bracket
  return t.replace(/\s+/g, ' ').trim();
}
async function readLine(L, name) {
  const { session, labels: lab } = await model(name);
  const y = (await session.run({ x: lineTensor(L) })).y, [, C, T] = y.dims, v = y.data;
  let prev = 0, s = '';
  for (let t = 0; t < T; t++) {
    let best = 0, bv = -Infinity;
    for (let c = 0; c < C; c++) { const q = v[c * T + t]; if (q > bv) { bv = q; best = c; } }
    if (best && best !== prev) s += lab[best];
    prev = best;
  }
  return tidy(logical(s));
}

window.SertoOCR = { cutLines, readLine, model, fromImageData, toCanvas, crop, resize, flat, rotate, tilt, pitch, rowProfile, findPeaks, logical, tidy };
})();

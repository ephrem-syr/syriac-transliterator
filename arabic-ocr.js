/* Printed Arabic OCR in the browser, no server.
   The line reader of Waraqa (https://github.com/ieasybooks/waraqa, Apache-2.0) fine-tuned on printed liturgy books
   (models/arabic_waraqa.onnx, see models/arabic_waraqa.LICENSE.txt), on onnxruntime-web. It reads words, numbers,
   punctuation, vowel marks and kashida; vowel marks and kashida are left out of the result.
   Bible references whose chapter or verse does not exist (models/bible_verses.json, from the public-domain
   Van Dyck Bible) are reported in `doubts`, not changed.
   Runs on WebGPU when the page loads ort.webgpu.min.js and the browser has it, otherwise on one WebAssembly thread.
   Tuned on Madedono pages rendered at 4.2× (lines about 75–125 px tall).
   ArabicOCR.read(canvas, oneLine, digits) → { text, doubts, blocks: [{ paragraphs: [{ lines: [{ bbox, words: [{ text, bbox, left }] }] }] }] }
   (digits: the picture is one small number; left: the left edge of a word's last letter, without the punctuation after it)
   (the shape tesseract.js gives), words in reading order, right to left. Needs window.ort.
   The reader used before (PaddleOCR's) is on the branch archive/arabic-ocr-paddle, a Google Cloud Vision option on
   archive/google-vision-key. */
(() => {
'use strict';
const MODEL = 'models/arabic_waraqa.onnx?v=1', CHARS = 'models/arabic_waraqa_chars.json?v=1', VERSES = 'models/bible_verses.json?v=1';
const H = 64, MAXW = 2048, PAD = 16;   // the model's line height, its widest line, white columns after a line as in training
const opts = { ep: null };
const INK = 160;

let sess = null, chars = null, verses = null;
function load() {
  if (!sess) sess = (async () => {
    chars = ['', ...await (await fetch(CHARS)).json()];          // 0 is the CTC blank
    verses = await (await fetch(VERSES)).json();
    ort.env.wasm.numThreads = 1;
    let s = null;
    if (!opts.ep && navigator.gpu && ort.env.webgpu) {
      try {
        if (await navigator.gpu.requestAdapter()) s = await ort.InferenceSession.create(MODEL, { executionProviders: ['webgpu'], logSeverityLevel: 3 });
      } catch (e) { s = null; }
      if (s) opts.gpu = true;
    }
    return s || ort.InferenceSession.create(MODEL, { executionProviders: opts.ep || ['wasm'], logSeverityLevel: 3 });
  })();
  return sess;
}

// ---------- lines: rows of ink, marks above and below joined to their line ----------
function grey(cv) {
  const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data, g = new Uint8Array(cv.width * cv.height);
  for (let i = 0; i < g.length; i++) g[i] = (d[4 * i] * 299 + d[4 * i + 1] * 587 + d[4 * i + 2] * 114) / 1000;
  return g;
}
function cutLines(g, w, h) {
  const ink = new Int32Array(h);
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) if (g[y * w + x] < INK) n++; ink[y] = n; }
  const runs = []; let y0 = -1;
  for (let y = 0; y <= h; y++) {
    if (y < h && ink[y] > 0) { if (y0 < 0) y0 = y; }
    else if (y0 >= 0) { runs.push([y0, y]); y0 = -1; }
  }
  const out = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] < 18 && (r[1] - r[0] < 40 || last[1] - last[0] < 40)) last[1] = r[1];
    else out.push(r);
  }
  let lines = out.filter(r => r[1] - r[0] > 8);
  // two lines whose marks touch: cut a band much taller than the others at its thinnest row near the middle
  const hs = lines.map(r => r[1] - r[0]).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)] || 0;
  if (lines.length > 1) {
    const split = [];
    for (const r of lines) {
      if (r[1] - r[0] > 1.7 * med) {
        let best = -1, bv = 1e9;
        for (let y = r[0] + Math.round(0.3 * (r[1] - r[0])); y < r[1] - Math.round(0.3 * (r[1] - r[0])); y++) if (ink[y] < bv) { bv = ink[y]; best = y; }
        split.push([r[0], best], [best, r[1]]);
      } else split.push(r);
    }
    lines = split;
  }
  return lines;
}

// ---------- one line through the model: characters left to right, with their x ----------
// The line is framed as Waraqa frames its training lines (its line_crops): the tallest band of ink rows in y0…y1, with
// the marks near it but not slivers of the lines above and below, then margins of a fifth of its height above and
// below and two fifths at the sides.
function frame(g, W, y0, y1) {
  const h = y1 - y0, hist = new Float64Array(256);
  for (let i = y0 * W; i < y1 * W; i++) hist[g[i]]++;
  let lo = 0; while (lo < 255 && !hist[lo]) lo++;
  let hi = 255; for (let n = 0.01 * h * W; hi > lo && (n -= hist[hi]) > 0;) hi--;
  if (hi - lo < 25) return null;
  // Otsu's threshold between ink and paper
  let all = 0; for (let v = 0; v < 256; v++) all += v * hist[v];
  let n0 = 0, s0 = 0, otsu = lo, top = -1;
  for (let v = 0; v < 256; v++) {
    n0 += hist[v]; s0 += v * hist[v]; const n1 = h * W - n0; if (!n0 || !n1) continue;
    const m = s0 / n0 - (all - s0) / n1, q = n0 * n1 * m * m; if (q > top) { top = q; otsu = v; }
  }
  const strict = Math.min(otsu, lo + 0.5 * (hi - lo)), loose = Math.min(otsu, lo + 0.8 * (hi - lo));
  const rowInk = (y, a, z, lim) => { let n = 0; for (let x = a; x < z; x++) if (g[(y0 + y) * W + x] <= lim) n++; return n; };
  const colInk = (x, a, z, lim) => { for (let y = a; y < z; y++) if (g[(y0 + y) * W + x] <= lim) return true; return false; };
  // runs of rows with ink; those close together are one
  const min = Math.max(1, 0.003 * W); let runs = [], from = -1;
  for (let y = 0; y <= h; y++) {
    if (y < h && rowInk(y, 0, W, strict) > min) { if (from < 0) from = y; }
    else if (from >= 0) { runs.push([from, y]); from = -1; }
  }
  if (!runs.length) return null;
  const size = r => r[1] - r[0], tall = () => Math.max(...runs.map(size)), gap = Math.max(1, 0.18 * tall()), joined = [runs[0]];
  for (const r of runs.slice(1)) { const l = joined[joined.length - 1]; if (r[0] - l[1] <= gap) l[1] = r[1]; else joined.push(r); }
  runs = joined;
  // small runs (dots, vowel marks) go to the band they are near
  const T = tall(); let bands = runs.filter(r => size(r) >= 0.4 * T).map(r => [...r]); const more = [];
  for (const r of runs.filter(r => size(r) < 0.4 * T).sort((p, q) => size(q) - size(p))) {
    const far = b => Math.max(r[0] - b[1], b[0] - r[1]), b = bands.reduce((p, q) => far(q) < far(p) ? q : p);
    if (far(b) <= 0.55 * size(b)) { b[0] = Math.min(b[0], r[0]); b[1] = Math.max(b[1], r[1]); }
    else if (size(r) >= 0.25 * T) more.push(r);
  }
  bands = [...bands, ...more].sort((p, q) => p[0] - q[0]);
  const full = bands.filter(r => !((r[0] === 0 || r[1] === h) && size(r) < 0.75 * T)); if (full.length) bands = full;
  let [t, b] = bands.reduce((p, q) => size(q) > size(p) ? q : p);
  let l = 0, r = W; while (l < W && !colInk(l, t, b, strict)) l++; while (r > l && !colInk(r - 1, t, b, strict)) r--;
  if (r <= l) return null;
  // out to the ends of the strokes, by at most a third of the height
  const grow = Math.max(1, Math.round(0.35 * (b - t))), need = Math.max(1, 0.003 * (r - l)), t0 = t, b0 = b, l0 = l, r0 = r;
  while (t > Math.max(0, t0 - grow) && rowInk(t - 1, l0, r0, loose) >= need) t--;
  while (b < Math.min(h, b0 + grow) && rowInk(b, l0, r0, loose) >= need) b++;
  while (l > Math.max(0, l0 - grow) && colInk(l - 1, t, b, loose)) l--;
  while (r < Math.min(W, r0 + grow) && colInk(r, t, b, loose)) r++;
  const pv = Math.max(2, Math.round(0.2 * (b - t))), ph = Math.max(2, Math.round(0.4 * (b - t)));
  return { x0: l, x1: r, y0: y0 + t, y1: y0 + b, X0: l - ph, X1: r + ph, Y0: y0 + t - pv, Y1: y0 + b + pv };
}
// a small number alone in its picture (a footnote's), about 17 px tall: all its ink, with wider margins
function frameNumber(g, W, h) {
  let l = W, r = -1, t = h, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) if (g[y * W + x] < INK) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; b = y; }
  if (r < 0) return null;
  l = Math.max(0, l - 1); t = Math.max(0, t - 1); r = Math.min(W, r + 2); b = Math.min(h, b + 2);
  const pv = Math.round(0.5 * (b - t)), ph = Math.round(0.4 * (b - t));
  return { x0: l, x1: r, y0: t, y1: b, X0: l - ph, X1: r + ph, Y0: t - pv, Y1: b + pv };
}
// the framed line scaled to 64 rows, each new pixel the average of those it covers; ink 1, paper 0
function lineInput(g, W, y0, y1, f) {
  const fh = f.Y1 - f.Y0, fw = f.X1 - f.X0, nw = Math.max(8, Math.min(MAXW, Math.round(fw * H / fh)));
  const at = (x, y) => { x += f.X0; y += f.Y0; return x < 0 || x >= W || y < y0 || y >= y1 ? 0 : 1 - g[y * W + x] / 255; };
  const spans = (n, m) => Array.from({ length: m }, (_, i) => {
    const k = n / m;
    if (k < 1) {                                                 // enlarging: between the two nearest pixels
      const c = Math.max(0, Math.min(n - 1, (i + 0.5) * k - 0.5)), a = Math.floor(c), f = c - a;
      return f ? [[a, 1 - f], [a + 1, f]] : [[a, 1]];
    }
    const out = [], a = i * k, b = Math.min(n, a + k);
    for (let p = Math.floor(a); p < b; p++) { const f = Math.min(b, p + 1) - Math.max(a, p); if (f > 1e-6) out.push([p, f / (b - a)]); }
    return out;
  });
  const sx = spans(fw, nw), sy = spans(fh, H), w = Math.ceil((nw + PAD) / 4) * 4, x = new Float32Array(H * w);
  const scaled = new Map();                                      // source rows scaled across, kept while still needed
  for (let y = 0; y < H; y++) {
    for (const [p, e] of sy[y]) {
      let r = scaled.get(p);
      if (!r) {
        r = new Float32Array(nw);
        for (let i = 0; i < nw; i++) { let s = 0; for (const [q, k] of sx[i]) s += k * at(q, p); r[i] = s; }
        scaled.set(p, r); scaled.delete(p - 3);
      }
      for (let i = 0; i < nw; i++) x[y * w + i] += e * r[i];
    }
  }
  return { x, w, nw, left: f.X0, scale: fw / nw };
}
async function readLine(g, W, y0, y1, f, digits = false) {
  const s = await load(), { x, w, nw, left, scale } = lineInput(g, W, y0, y1, f);
  const r = await s.run({ image: new ort.Tensor('float32', x, [1, 1, H, w]), widths: new ort.Tensor('int64', BigInt64Array.from([BigInt(nw)]), [1]) });
  const p = r.logprobs, C = p.dims[2], T = Math.min(p.dims[1], Number(r.lengths.data[0])), v = p.data, out = [];
  let prev = 0;
  for (let t = 0; t < T; t++) {
    let k = 0, best = -Infinity;
    for (let j = 0; j < C; j++) if (v[t * C + j] > best && (!digits || j === 0 || /[\u0660-\u0669]/.test(chars[j]))) { best = v[t * C + j]; k = j; }
    if (k !== prev && k !== 0) out.push({ ch: chars[k], x: left + (t + 0.5) * nw / T * scale });
    prev = k;
  }
  return out;
}

// visual (left to right) → reading order. As in Unicode's bidi rules, digits joined by / : . , ، make one run that
// stays left to right; a dash does not join them, so in a range the runs follow the text right to left:
// "٣١٧-٣٠٩ ص" on the page is "ص ٣٠٩-٣١٧" (pages 309 to 317), "٤٠-٣٩/١٩ يو" is "يو ٣٩/١٩-٤٠".
// Brackets are read by their shape, so in right-to-left text they are turned round.
const LTR = /[0-9\u0660-\u0669]+(?:[\/:.,\u060C][0-9\u0660-\u0669]+)*|[A-Za-z\u00C0-\u024F]+(?:[.'’\-][A-Za-z\u00C0-\u024F]+)*/g;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«', '‹': '›', '›': '‹' };
const logical = s => [...s].reverse().map(c => MIRROR[c] || c).join('').replace(LTR, m => [...m].reverse().join(''));
// vowel marks, kashida and invisible characters are dropped; Persian digits and letters become Arabic ones
const DROP = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200B-\u200F]/;
const FIX = { 'ی': 'ي', 'ک': 'ك', '٭': '*' };
[...'۰۱۲۳۴۵۶۷۸۹'].forEach((c, i) => { FIX[c] = '٠١٢٣٤٥٦٧٨٩'[i]; });

// ---------- Bible references: chapter and verse must exist (verse counts from the Van Dyck Bible) ----------
// the book writes verse/chapter: "لو ٤٣/١" (Luke 1:43), "يو ٣٩/١٩-٤٠" (John 19:39–40)
const BOOKS = { 'تك': 'GEN', 'خر': 'EXO', 'لا': 'LEV', 'عد': 'NUM', 'تث': 'DEU', 'يش': 'JOS', 'قض': 'JDG', 'را': 'RUT', 'صم': 'SA', 'مل': 'KI', 'أخ': 'CH',
  'عز': 'EZR', 'نح': 'NEH', 'أس': 'EST', 'أي': 'JOB', 'أم': 'PRO', 'جا': 'ECC', 'نش': 'SOL', 'أش': 'ISA', 'إش': 'ISA', 'إر': 'JER', 'ار': 'JER', 'مرا': 'LAM',
  'حز': 'EZE', 'دا': 'DAN', 'هو': 'HOS', 'يوء': 'JOE', 'عا': 'AMO', 'عو': 'OBA', 'يون': 'JON', 'مي': 'MIC', 'نا': 'NAH', 'حب': 'HAB', 'صف': 'ZEP', 'حج': 'HAG',
  'زك': 'ZEC', 'ملا': 'MAL', 'مت': 'MAT', 'مر': 'MAR', 'لو': 'LUK', 'يو': 'JOH', 'رسل': 'ACT', 'أع': 'ACT', 'روم': 'ROM', 'رو': 'ROM', 'قور': 'CO', 'كو': 'CO',
  'غلا': 'GAL', 'غل': 'GAL', 'أف': 'EPH', 'فل': 'PHI', 'قول': 'COL', 'كول': 'COL', 'تس': 'TH', 'تيم': 'TI', 'طي': 'TIT', 'تي': 'TIT', 'فلم': 'PHM',
  'عب': 'HEB', 'يع': 'JAM', 'بط': 'PE', 'يه': 'JUD', 'رؤ': 'REV' };
const NUMBERED = { SA: 2, KI: 2, CH: 2, CO: 2, TH: 2, TI: 2, PE: 2 };
const AD = s => +[...s].map(c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).join('');
function refOk(book, t) {
  const m = t.match(/^([٠-٩]+)\/([٠-٩]+)(?:[-–]([٠-٩]+))?$/);
  if (!m) return null;
  const ch = verses[book]; if (!ch) return null;
  const c = AD(m[2]), v1 = AD(m[1]), v2 = m[3] ? AD(m[3]) : v1;
  if (book === 'PSA') return c >= 1 && c <= 151;                 // psalm numbering differs between Bibles
  return c >= 1 && c <= ch.length && v1 >= 1 && v2 >= 1 && v1 <= ch[c - 1] && v2 <= ch[c - 1];
}
function checkRefs(words, doubts) {
  let book = null, num = '';
  for (const w of words) {
    const bare = w.text.replace(/^[("]+|[)"؛،.:]+$/g, '');
    const ab = bare.match(/^([١٢٣]?)(\S+)$/);
    if (ab && BOOKS[ab[2]] !== undefined && !/[٠-٩]/.test(ab[2])) {
      let b = BOOKS[ab[2]];
      if (NUMBERED[b]) b = (AD(ab[1]) || 1) + b;
      else if (b === 'JOH' && ab[1]) b = AD(ab[1]) + 'JO';          // ١يو: the letters of John
      book = b;
      continue;
    }
    if (!book) continue;
    if (!/[٠-٩]/.test(bare)) { if (/[\u0621-\u064A]{2}/.test(bare)) book = null; continue; }
    const t = bare.replace(/[\u0621-\u064A]+/g, '');
    const ok = refOk(book, t);
    if (ok === null || ok) continue;
    // the book's name is itself often misread or lost, so nothing is changed: the reference is only reported
    doubts.push(w.text);
  }
}

async function read(cv, oneLine = false, digits = false) {
  const W = cv.width, Hc = cv.height, g = grey(cv);
  await load();
  const lines = [], doubts = [];
  for (const [y0, y1] of oneLine ? [[0, Hc]] : cutLines(g, W, Hc)) {
    const f = digits ? frameNumber(g, W, Hc) : frame(g, W, y0, y1);
    if (!f) continue;
    const box = { x0: f.x0, x1: f.x1, y0: f.y0, y1: f.y1 };
    // words, left to right on the page
    const words = []; let cur = null;
    for (const u of await readLine(g, W, y0, y1, f, digits)) {
      if (DROP.test(u.ch)) continue;
      if (/\s/.test(u.ch)) { cur = null; continue; }
      if (!cur) words.push(cur = { vis: '', bbox: { x0: u.x, x1: u.x, y0: box.y0, y1: box.y1 } });
      cur.vis += FIX[u.ch] || u.ch; cur.bbox.x1 = u.x;
      if (cur.left === undefined && /[\p{L}\p{N}]/u.test(u.ch)) cur.left = u.x - 6;
    }
    for (const w of words) {
      w.text = logical(w.vis).replace(/(^|[^.])\.\.$/, '$1.'); delete w.vis;   // two full stops: specks of a painted-out footnote number
      w.bbox.x0 -= 6; w.bbox.x1 += 6;                            // from character centres to the word's edges
    }
    words.reverse();                                             // right to left: reading order
    // a range printed with a little space at its dash is one word: "٢٢٧ -٢٣٠"
    for (let i = words.length - 2; i >= 0; i--) {
      const a = words[i], b = words[i + 1];
      if ((/[٠-٩]$/.test(a.text) && /^[-–][٠-٩]/.test(b.text)) || (/[٠-٩][-–]$/.test(a.text) && /^[٠-٩]/.test(b.text))) {
        a.text += b.text; a.bbox.x0 = b.bbox.x0; words.splice(i + 1, 1);
      }
    }
    checkRefs(words, doubts);
    if (words.some(w => w.left !== undefined)) lines.push({ bbox: { ...box }, words });
  }
  const text = lines.map(l => l.words.map(w => w.text).join(' ')).join('\n');
  return { text, doubts, blocks: [{ paragraphs: [{ lines }] }] };   // doubts: references that cannot be right
}

window.ArabicOCR = { read, opts };
})();

/* Printed Arabic OCR in the browser, no server.
   Words: PaddleOCR's Arabic line reader (arabic_PP-OCRv5_mobile_rec, Apache-2.0, models/arabic_rec.onnx) on onnxruntime-web.
   Numbers: that model loses most Arabic-Indic numbers and brackets, so groups with digits come from Tesseract's
   Persian model ('fas'), which reads ١٢٣ far better than its Arabic one, and replace what Paddle read at that place.
   Tuned on Madedono pages rendered at 4.2× (lines about 75–125 px tall).
   ArabicOCR.read(canvas, oneLine) → { text, blocks: [{ paragraphs: [{ lines: [{ bbox, words: [{ text, bbox }] }] }] }] }
   (the shape tesseract.js gives), words in reading order, right to left. Needs window.ort and window.Tesseract. */
(() => {
'use strict';
const MODEL = 'models/arabic_rec.onnx?v=1', CHARS = 'models/arabic_rec_chars.json?v=1';
const H = 48;            // the model's input height
const XS = 1.0;          // horizontal scale of a line before reading (pixels of a page drawn at 4.2×)
const INK = 160;

let sess = null, chars = null, tess = null;
function paddle() {
  if (!sess) sess = (async () => {
    chars = ['', ...await (await fetch(CHARS)).json(), ' '];          // 0 is the CTC blank, the last one a space
    ort.env.wasm.numThreads = 1;
    return ort.InferenceSession.create(MODEL, { executionProviders: ['wasm'], logSeverityLevel: 3 });   // the model's unused-initializer warnings are noise
  })();
  return sess;
}
function tesseract() {
  if (!tess) tess = (async () => {
    const w = await Tesseract.createWorker('fas', 1, {});
    await w.setParameters({ preserve_interword_spaces: '1' });
    return w;
  })();
  return tess;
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

// ---------- one line through the Paddle model: characters left to right, with their x ----------
async function readLine(cv, x0, y0, x1, y1) {
  const s = await paddle();
  const w = x1 - x0, h = y1 - y0, nw = Math.max(16, Math.round(w * XS));
  const c = document.createElement('canvas'); c.width = nw; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, nw, H); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cv, x0, y0, w, h, 0, 0, nw, H);
  const d = ctx.getImageData(0, 0, nw, H).data, x = new Float32Array(3 * H * nw), N = H * nw;
  for (let i = 0; i < N; i++) {                                  // BGR, scaled to -1…1
    x[i] = d[4 * i + 2] / 127.5 - 1; x[N + i] = d[4 * i + 1] / 127.5 - 1; x[2 * N + i] = d[4 * i] / 127.5 - 1;
  }
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, nw]) });
  const p = r[s.outputNames[0]], T = p.dims[1], C = p.dims[2], v = p.data, out = [];
  let prev = 0;
  for (let t = 0; t < T; t++) {
    let k = 0, best = -1e9;
    for (let j = 0; j < C; j++) if (v[t * C + j] > best) { best = v[t * C + j]; k = j; }
    if (k !== prev && k !== 0) out.push({ ch: chars[k], x: x0 + (t + 0.5) * w / T });
    prev = k;
  }
  return out;
}

// ---------- numbers from Tesseract ----------
const DIG = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
// the Persian model reads Arabic ٤ as 4, ٥ as 0 and ٦ as ٩ (U+0669); Persian digits and letters become Arabic ones
const FIX = { '\u0669': '٦', '0': '٥', '»': '،', 'ی': 'ي', 'ک': 'ك' };
'۰۱۲۳۴۵۶۷۸۹'.split('').forEach((c, i) => { FIX[c] = '٠١٢٣٤٥٦٧٨٩'[i]; });
'123456789'.split('').forEach((c, i) => { FIX[c] = '١٢٣٤٥٦٧٨٩'[i]; });
function fixToken(t) {
  t = t.replace(/[\u200E\u200F\u202A-\u202E]/g, '');
  // the full stop after a reference sits left of it and comes out as the Persian zero, which is a dot: "۰۴۳/۱" is "٤٣/١."
  const stop = t.match(/^([(]?)[۰٠]\.?(?=[0-9\u0660-\u0669\u06F0-\u06F9])/);
  if (stop) t = stop[1] + t.slice(stop[0].length) + (/[.]$/.test(t) ? '' : '.');
  t = t.replace(/./g, c => FIX[c] || c);
  const m = t.match(/^([،.؛]*)\)(.*)\(([،.؛]*)$/);      // ")٩٠٣(،" as it comes out of a right-to-left run
  return m ? `(${m[2]})${m[1]}${m[3]}` : t;
}

// visual (left to right) → reading order; a run of digits stays left to right
const NUM = /[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[\/:.,\-\u2013\u060C][0-9\u0660-\u0669\u06F0-\u06F9]+)*/g;
const logical = s => [...s].reverse().join('').replace(NUM, m => [...m].reverse().join(''));

async function read(cv, oneLine = false) {
  const W = cv.width, Hc = cv.height, g = grey(cv);
  let bands = oneLine ? [[0, Hc]] : cutLines(g, W, Hc);
  const t = await tesseract();
  await t.setParameters({ tessedit_pageseg_mode: oneLine ? '7' : '6' });
  const tr = await t.recognize(cv, {}, { blocks: true });
  const tw = [];
  for (const b of tr.data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) tw.push(w);
  const lines = [];
  for (const [y0, y1] of bands) {
    // the ink's left and right edge
    let a = W, z = -1;
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (g[y * W + x] < INK) { if (x < a) a = x; if (x > z) z = x; }
    if (z < 0) continue;
    const x0 = Math.max(0, a - 8), x1 = Math.min(W, z + 9), ly0 = Math.max(0, y0 - 6), ly1 = Math.min(Hc, y1 + 6);
    let units = (await readLine(cv, x0, ly0, x1, ly1)).map(u => ({ ...u, tok: false }));
    // Tesseract's words with digits that sit on this line replace what Paddle read under them
    for (const w of tw) {
      const cy = (w.bbox.y0 + w.bbox.y1) / 2;
      if (cy < y0 || cy >= y1) continue;
      if (!DIG.test(w.text)) {
        // Paddle drops brackets: put back those Tesseract sees at a word's ends ('(' opens it on the right)
        const opens = /^[(«"]*\(/.test(w.text.replace(/[\u200E\u200F]/g, '')), closes = /\)[.،؛:»"]*$/.test(w.text.replace(/[\u200E\u200F]/g, ''));
        if (opens && !units.some(u => '()'.includes(u.ch) && Math.abs(u.x - w.bbox.x1) < 25)) units.push({ ch: '(', x: w.bbox.x1 + 1, tok: true, br: 'open', bbox: w.bbox });
        if (closes && !units.some(u => '()'.includes(u.ch) && Math.abs(u.x - w.bbox.x0) < 25)) units.push({ ch: ')', x: w.bbox.x0 - 1, tok: true, br: 'close', bbox: w.bbox });
        continue;
      }
      const inside = units.filter(u => u.x >= w.bbox.x0 - 2 && u.x <= w.bbox.x1 + 2);
      // a lone Latin digit (not 4 or 0, which are ٤ and ٥) that Paddle saw nothing like is a stretched letter misread
      const lone = (w.text.match(/[0-9\u0660-\u0669\u06F0-\u06F9]/g) || []).length === 1 && !/[()\/\-]/.test(w.text) && !inside.some(u => DIG.test(u.ch));
      if (lone && /[1-35-9]/.test(w.text)) continue;
      // nor any lone digit where Paddle read letters
      if (lone && inside.filter(u => /[\u0621-\u064A]/.test(u.ch)).length >= 2) continue;
      units = units.filter(u => !inside.includes(u));
      units.push({ ch: fixToken(w.text), x: (w.bbox.x0 + w.bbox.x1) / 2, tok: true, bbox: w.bbox });
    }
    units.sort((p, q) => p.x - q.x);
    // words, left to right on the page
    const words = []; let cur = null;
    const end = () => { if (cur) { words.push(cur); cur = null; } };
    for (const u of units) {
      if (u.br) { end(); words.push({ text: u.ch, br: u.br, bbox: { x0: u.x, x1: u.x, y0: ly0, y1: ly1 } }); continue; }
      if (u.tok) { end(); words.push({ text: u.ch, bbox: { ...u.bbox } }); continue; }
      if (u.ch === ' ') { end(); continue; }
      if (!cur) cur = { vis: '', bbox: { x0: u.x, x1: u.x, y0: ly0, y1: ly1 } };
      cur.vis += u.ch; cur.bbox.x1 = u.x;
    }
    end();
    for (const w of words) if (w.vis !== undefined) {
      w.text = logical(w.vis); delete w.vis;
      w.bbox.x0 -= 6; w.bbox.x1 += 6;                            // from character centres to the word's edges
    }
    words.reverse();                                             // right to left: reading order
    // a bracket joins the word it belongs to: '(' the next one, ')' the one before
    for (let i = words.length - 1; i >= 0; i--) {
      const w = words[i];
      if (w.br === 'open') { if (words[i + 1]) words[i + 1].text = '(' + words[i + 1].text; words.splice(i, 1); }
      else if (w.br === 'close') { if (words[i - 1]) words[i - 1].text = words[i - 1].text.replace(/([.،؛:!؟]*)$/, ')$1'); words.splice(i, 1); }
    }
    if (words.length) lines.push({ bbox: { x0, x1, y0: ly0, y1: ly1 }, words });
  }
  const text = lines.map(l => l.words.map(w => w.text).join(' ')).join('\n');
  return { text, blocks: [{ paragraphs: [{ lines }] }] };
}

window.ArabicOCR = { read };
})();

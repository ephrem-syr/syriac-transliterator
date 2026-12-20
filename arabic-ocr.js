/* Printed Arabic OCR in the browser, no server.
   PaddleOCR's Arabic line reader (arabic_PP-OCRv5_mobile_rec, Apache-2.0) fine-tuned for printed liturgy books
   (models/arabic_rec.onnx, see models/arabic_rec.LICENSE.txt), on onnxruntime-web. It was trained on
   Bible text rendered in Times New Roman and other Naskh faces with Arabic-Indic references, brackets, quotes,
   vowel marks and kashida, so it reads words, numbers and punctuation itself: vowel marks and kashida are left out.
   Bible references whose chapter or verse does not exist (models/bible_verses.json, from the public-domain
   Van Dyck Bible) are reported in `doubts`, not changed.
   Runs on WebGPU when the page loads ort.webgpu.min.js and the browser has it, otherwise on one WebAssembly thread.
   Tuned on Madedono pages rendered at 4.2× (lines about 75–125 px tall).
   ArabicOCR.read(canvas, oneLine) → { text, doubts, blocks: [{ paragraphs: [{ lines: [{ bbox, words: [{ text, bbox }] }] }] }] }
   (the shape tesseract.js gives), words in reading order, right to left. Needs window.ort.
   With a Google Cloud Vision key saved in this browser (ArabicOCR.google.setKey), crops that carry their place on
   the page (canvas.at) are read by Google instead, one request a page; see the end of this file.
   Options kept from the version before fine-tuning (off; they made the fine-tuned reader worse or did nothing):
   tess (numbers and punctuation from Tesseract's Persian model; needs window.Tesseract), lex (Bible-word correction,
   models/arabic_words.txt), xs with several widths (the surest read wins), bucket (padded widths for WebGPU). */
(() => {
'use strict';
const MODEL = 'models/arabic_rec.onnx?v=2', CHARS = 'models/arabic_rec_chars.json?v=1';
const WORDS = 'models/arabic_words.txt?v=1', VERSES = 'models/bible_verses.json?v=1';   // from the Van Dyck Bible (public domain)
const H = 48;            // the model's input height
const XS = 1.0;          // horizontal scale of a line before reading (pixels of a page drawn at 4.2×)
const opts = { xs: [XS], tess: false, punct: false, lex: false, delta: 3, refs: true, spaces: false, gap: 8, ep: null, bucket: 0 };
const INK = 160;

let sess = null, chars = null, tess = null, marks = null, lex = null, verses = null;
function paddle() {
  if (!sess) sess = (async () => {
    chars = ['', ...await (await fetch(CHARS)).json(), ' '];          // 0 is the CTC blank, the last one a space
    // vowel marks and kashida count as blank: the booklet drops them, and read as letters they are the commonest mistake
    marks = chars.map((c, i) => /^[\u064B-\u0652\u0670\u0640]$/.test(c) ? i : -1).filter(i => i >= 0);
    if (opts.lex) lex = new Set((await (await fetch(WORDS)).text()).split('\n'));
    verses = await (await fetch(VERSES)).json();
    ort.env.wasm.numThreads = 1;
    // WebGPU where the browser has it and onnxruntime was loaded with it (ort.webgpu.min.js): about four times faster
    let s = null;
    if (!opts.ep && navigator.gpu && ort.env.webgpu) {
      try {
        if (await navigator.gpu.requestAdapter()) s = await ort.InferenceSession.create(MODEL, { executionProviders: ['webgpu'], logSeverityLevel: 3 });
      } catch (e) { s = null; }
      if (s) opts.gpu = true;
    }
    if (!s) s = await ort.InferenceSession.create(MODEL, { executionProviders: opts.ep || ['wasm'], logSeverityLevel: 3 });
    return s;   // the model's unused-initializer warnings are noise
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
async function readLine(cv, x0, y0, x1, y1, xs = XS) {
  const s = await paddle();
  const w = x1 - x0, h = y1 - y0, nw = Math.max(16, Math.round(w * xs));
  // widths rounded up to a few sizes (white on the right) so a GPU backend can reuse its compiled shaders:
  // steps of about a tenth, as much white makes a short line read worse
  const bw = opts.bucket ? Math.ceil(64 * Math.pow(1 + opts.bucket, Math.ceil(Math.log(Math.max(nw, 64) / 64) / Math.log(1 + opts.bucket))) / 8) * 8 : nw;
  const c = document.createElement('canvas'); c.width = bw; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bw, H); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cv, x0, y0, w, h, 0, 0, nw, H);
  const d = ctx.getImageData(0, 0, bw, H).data, x = new Float32Array(3 * H * bw), N = H * bw;
  for (let i = 0; i < N; i++) {                                  // BGR, scaled to -1…1
    x[i] = d[4 * i + 2] / 127.5 - 1; x[N + i] = d[4 * i + 1] / 127.5 - 1; x[2 * N + i] = d[4 * i] / 127.5 - 1;
  }
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, bw]) });
  const p = r[s.outputNames[0]], T = p.dims[1], C = p.dims[2], v = p.data;
  let prev = 0, lp = 0;
  const em = [];
  for (let t = 0; t < T; t++) {
    let k = 0, best = -1e9;
    for (let j = 0; j < C; j++) if (v[t * C + j] > best) { best = v[t * C + j]; k = j; }
    lp += Math.log(Math.max(best, 1e-6));                        // the model ends in a softmax
    if (k !== prev && k !== 0) em.push({ ch: chars[k], t });
    prev = k;
  }
  let out = em;
  if (opts.lex && lex) {
    // for weighing words, vowel marks and kashida count as blank (the dictionary has none)
    const f = new Float32Array(v);
    for (let t = 0; t < T; t++) { let m = 0; for (const j of marks) { m += f[t * C + j]; f[t * C + j] = 0; } f[t * C] += m; }
    out = lexFix(em, f, T, C);
  }
  const Tw = T * nw / bw;                                        // time steps that cover the line itself
  for (const u of out) u.x = x0 + (u.t + 0.5) * w / Tw;
  out.conf = lp / T;
  return out;
}

// ---------- a word Paddle read that is not Arabic as the Bible spells it: the nearest one that fits the picture as well ----------
const LETTER = /^[\u0621-\u064A]$/, LETTERS = [...'ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىي'];
const PRE = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك'], SUF = ['هما', 'كم', 'هم', 'هن', 'ها', 'نا', 'ه', 'ك', 'ي'];
function known(w) {
  if (lex.has(w)) return true;
  for (const p of PRE) if (w.startsWith(p) && w.length - p.length >= 2) { const r = w.slice(p.length); if (lex.has(r) || lex.has('ال' + r)) return true; }
  for (const x of SUF) if (w.endsWith(x) && w.length - x.length >= 2 && lex.has(w.slice(0, -x.length))) return true;
  return false;
}
// one letter changed, added or two swapped (never one taken away: that turned right words the Bible lacks into wrong ones)
function near(w) {
  const out = new Set();
  for (let i = 0; i <= w.length; i++) for (const c of LETTERS) {
    if (i < w.length && c !== w[i]) out.add(w.slice(0, i) + c + w.slice(i + 1));
    out.add(w.slice(0, i) + c + w.slice(i));
  }
  for (let i = 0; i + 1 < w.length; i++) out.add(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2));
  return [...out].filter(x => lex.has(x));
}
// log probability that time steps a…b-1 spell seq (class ids), by the CTC forward sum
function ctc(v, C, a, b, seq) {
  const L = 2 * seq.length + 1, ext = new Int32Array(L);
  seq.forEach((c, i) => { ext[2 * i + 1] = c; });
  const lse = (x, y) => x === -Infinity ? y : y === -Infinity ? x : Math.max(x, y) + Math.log1p(Math.exp(-Math.abs(x - y)));
  let al = new Float64Array(L).fill(-Infinity);
  al[0] = Math.log(v[a * C] + 1e-12); if (L > 1) al[1] = Math.log(v[a * C + ext[1]] + 1e-12);
  for (let t = a + 1; t < b; t++) {
    const n = new Float64Array(L).fill(-Infinity);
    for (let k = 0; k < L; k++) {
      let x = al[k];
      if (k > 0) x = lse(x, al[k - 1]);
      if (k > 1 && ext[k] !== 0 && ext[k] !== ext[k - 2]) x = lse(x, al[k - 2]);
      n[k] = x + Math.log(v[t * C + ext[k]] + 1e-12);
    }
    al = n;
  }
  return L > 1 ? lse(al[L - 1], al[L - 2]) : al[0];
}
function lexFix(em, v, T, C) {
  const id = new Map(chars.map((c, i) => [c, i]));
  // runs of letters (left to right on the page, so a word's letters come reversed)
  const runs = []; let cur = null;
  const MARK = /^[\u064B-\u0652\u0670\u0640]$/;
  for (const u of em) {
    if (LETTER.test(u.ch) || (cur && MARK.test(u.ch))) { if (!cur) { cur = []; runs.push(cur); } cur.push(u); }
    else { cur = null; runs.push([u]); }
  }
  const out = [];
  runs.forEach((g, k) => {
    const word = g.filter(u => LETTER.test(u.ch)).map(u => u.ch).reverse().join('');
    if (word.length < 3 || !LETTER.test(g[0].ch) || known(word)) { out.push(...g); return; }
    const t0 = g[0].t, t1 = g[g.length - 1].t;
    let a = Math.max(0, t0 - 2), b = Math.min(T, t1 + 3);
    if (k > 0) a = Math.max(a, ((runs[k - 1][runs[k - 1].length - 1].t + t0) >> 1) + 1);
    if (k + 1 < runs.length) b = Math.min(b, ((t1 + runs[k + 1][0].t) >> 1) + 1);
    const score = w => ctc(v, C, a, b, [...w].reverse().map(c => id.get(c)));
    const base = score(word);
    let best = null;
    for (const c of near(word)) { const sc = score(c); if (!best || sc > best.sc) best = { sc, c }; }
    if (!best || best.sc <= base - opts.delta) { out.push(...g); return; }
    const n = best.c.length, vis = [...best.c].reverse();
    vis.forEach((ch, i) => out.push({ ch, t: n > 1 ? t0 + (t1 - t0) * i / (n - 1) : t0 }));
  });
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

// visual (left to right) → reading order. As in Unicode's bidi rules, digits joined by / : . , ، make one run that
// stays left to right; a dash does not join them, so in a range the runs follow the text right to left:
// "٣١٧-٣٠٩ ص" on the page is "ص ٣٠٩-٣١٧" (pages 309 to 317), "٤٠-٣٩/١٩ يو" is "يو ٣٩/١٩-٤٠"
const NUM = /[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[\/:.,\u060C][0-9\u0660-\u0669\u06F0-\u06F9]+)*/g;
const logical = s => [...s].reverse().join('').replace(NUM, m => [...m].reverse().join(''));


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

async function read(cv, oneLine = false) {
  const W = cv.width, Hc = cv.height, g = grey(cv);
  let bands = oneLine ? [[0, Hc]] : cutLines(g, W, Hc);
  // Tesseract reads the whole block in its worker while Paddle reads the lines here
  const tp = !opts.tess ? Promise.resolve({ data: { blocks: [] } }) : (async () => {
    const t = await tesseract();
    await t.setParameters({ tessedit_pageseg_mode: oneLine ? '7' : '6' });
    return t.recognize(cv, {}, { blocks: true });
  })();
  await paddle();
  const read1 = [];
  for (const [y0, y1] of bands) {
    // the ink's left and right edge
    let a = W, z = -1;
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (g[y * W + x] < INK) { if (x < a) a = x; if (x > z) z = x; }
    if (z < 0) continue;
    const x0 = Math.max(0, a - 8), x1 = Math.min(W, z + 9), ly0 = Math.max(0, y0 - 6), ly1 = Math.min(Hc, y1 + 6);
    let best = null;
    for (const xs of opts.xs) { const r = await readLine(cv, x0, ly0, x1, ly1, xs); if (!best || r.conf > best.conf) best = r; }
    read1.push({ y0, y1, x0, x1, ly0, ly1, chars: best });
  }
  const tr = await tp;
  const tw = [];
  for (const b of tr.data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) tw.push(w);
  const lines = [], doubts = [];
  for (const { y0, y1, x0, x1, ly0, ly1, chars: cs } of read1) {
    let units = cs.map(u => ({ ...u, tok: false }));
    if (opts.spaces) {
      // a gap between two of Tesseract's words where Paddle ran the letters together
      const on = tw.filter(w => { const cy = (w.bbox.y0 + w.bbox.y1) / 2; return cy >= y0 && cy < y1; }).sort((p, q) => p.bbox.x0 - q.bbox.x0);
      for (let i = 0; i + 1 < on.length; i++) {
        const g0 = on[i].bbox.x1, g1 = on[i + 1].bbox.x0;
        if (g1 - g0 < opts.gap) continue;
        if (units.some(u => u.ch === ' ' && u.x >= g0 - 10 && u.x <= g1 + 10)) continue;
        const L = units.filter(u => u.x < g0 + 3).length, R = units.filter(u => u.x > g1 - 3).length;
        if (L && R) units.push({ ch: ' ', x: (g0 + g1) / 2, tok: false });
      }
    }
    // Tesseract's words with digits that sit on this line replace what Paddle read under them
    for (const w of tw) {
      const cy = (w.bbox.y0 + w.bbox.y1) / 2;
      if (cy < y0 || cy >= y1) continue;
      if (!DIG.test(w.text)) {
        // Paddle drops brackets, quotes and most punctuation: put back what Tesseract sees at a word's ends
        // (in reading order: the start of a word is its right end, its end the left one)
        const t = w.text.replace(/[\u200E\u200F]/g, '').replace(/»/g, '،');
        const lead = (t.match(opts.punct ? /^[("«“]+/ : /^\(+/) || [''])[0].replace(/[«“]/g, '"');
        const trail = (t.match(opts.punct ? /[)"».:،؛؟!”]+$/ : /\)[.،؛:»"]*$/) || [''])[0].replace(/[»”]/g, '"');
        const near = (x, d) => units.some(u => !/[\u0621-\u064A\u0660-\u0669 ]/.test(u.ch) && Math.abs(u.x - x) < d);
        const letters = units.filter(u => /[\u0621-\u064A]/.test(u.ch) && u.x >= w.bbox.x0 - 4 && u.x <= w.bbox.x1 + 4).length;
        if (!letters) continue;                                  // Tesseract's word is not on anything Paddle read
        if (lead && !near(w.bbox.x1, 25)) units.push({ ch: lead, x: w.bbox.x1 + 1, tok: true, br: 'open', bbox: w.bbox });
        if (trail && !(opts.punct ? false : near(w.bbox.x0, 25))) {
          // what Paddle already has there is replaced by Tesseract's
          if (opts.punct) units = units.filter(u => !(/^[.:،؛؟!"()]$/.test(u.ch) && u.x < w.bbox.x0 + 12 && u.x > w.bbox.x0 - 30));
          units.push({ ch: trail, x: w.bbox.x0 - 1, tok: true, br: 'close', bbox: w.bbox });
        }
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
      if (w.br === 'open') { if (words[i + 1]) words[i + 1].text = w.text + words[i + 1].text; words.splice(i, 1); }
      else if (w.br === 'close') { if (words[i - 1]) words[i - 1].text = opts.punct ? words[i - 1].text.replace(/[.:،؛؟!"]+$/, '') + w.text : words[i - 1].text.replace(/([.،؛:!؟]*)$/, w.text.replace(/[^)]/g, '') + '$1'); words.splice(i, 1); }
    }
    if (opts.refs) checkRefs(words, doubts);
    if (words.length) lines.push({ bbox: { x0, x1, y0: ly0, y1: ly1 }, words });
  }
  const text = lines.map(l => l.words.map(w => w.text).join(' ')).join('\n');
  return { text, doubts, blocks: [{ paragraphs: [{ lines }] }] };   // doubts: references that cannot be right
}

// ---------- Google Cloud Vision, with the user's own key ----------
// The key is kept in this browser only (localStorage), never in the site's files. A crop made with its place on the
// page (canvas.at = { page, x, y, blank }) is read from one request for the whole page, shared by all its crops,
// so a page costs one request however many blocks it has. Persian digits come back as Arabic-Indic ones.
// Any failure (no billing, quota, network) turns Google off for the rest of the visit and the built-in reader goes on.
const KEY = 'google-vision-key', USE = 'google-vision-use';
const google = {
  error: '', pages: new WeakMap(),
  key: () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } },
  setKey(k) { k = (k || '').trim(); if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); google.error = ''; },
  on: () => !!google.key() && !google.error,
  // requests sent this month, in this browser
  used() { try { const u = JSON.parse(localStorage.getItem(USE) || '{}'); return u.m === new Date().toISOString().slice(0, 7) ? u.n : 0; } catch { return 0; } },
  count() { const m = new Date().toISOString().slice(0, 7); localStorage.setItem(USE, JSON.stringify({ m, n: google.used() + 1 })); },
};
const SEND = 0.6;          // the page is sent at 0.6 of its size (about 180 dpi): plenty for Google, a fifth of the bytes
async function googlePage(page) {
  if (!google.pages.has(page)) google.pages.set(page, (async () => {
    const c = document.createElement('canvas'); c.width = Math.round(page.width * SEND); c.height = Math.round(page.height * SEND);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(page, 0, 0, c.width, c.height);
    const content = c.toDataURL('image/jpeg', 0.9).split(',')[1];
    google.count();
    const r = await fetch('https://vision.googleapis.com/v1/images:annotate?key=' + encodeURIComponent(google.key()), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [{ image: { content }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['ar'] } }] }),
    });
    const j = await r.json().catch(() => ({}));
    const err = (j.error && j.error.message) || (j.responses && j.responses[0] && j.responses[0].error && j.responses[0].error.message);
    if (!r.ok || err) throw new Error(err || 'HTTP ' + r.status);
    // symbols with their centre on the page as drawn here; a line ends where Google marks a line break
    const lines = []; let cur = [];
    const box = v => { const xs = v.map(p => (p.x || 0) / SEND), ys = v.map(p => (p.y || 0) / SEND); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
    const fa = (j.responses[0] || {}).fullTextAnnotation || { pages: [] };
    for (const p of fa.pages) for (const b of p.blocks || []) for (const para of b.paragraphs || []) {
      for (const w of para.words || []) {
        const syms = (w.symbols || []).map(s => ({ ch: s.text.replace(/[۰-۹]/g, d => '٠١٢٣٤٥٦٧٨٩'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]), b: box(s.boundingBox.vertices) }));
        cur.push(syms);
        const br = (((w.symbols || []).slice(-1)[0] || {}).property || {}).detectedBreak;
        if (br && /LINE_BREAK|EOL_SURE_SPACE|HYPHEN/.test(br.type)) { lines.push(cur); cur = []; }
      }
      if (cur.length) { lines.push(cur); cur = []; }
    }
    return lines;
  })());
  return google.pages.get(page);
}
async function readGoogle(cv) {
  const { page, x: X, y: Y, blank = [] } = cv.at, W = cv.width, Hc = cv.height;
  const glines = await googlePage(page);
  const inside = (b, r) => { const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= r.x0 && cx < r.x1 && cy >= r.y0 && cy < r.y1; };
  const area = { x0: X, x1: X + W, y0: Y, y1: Y + Hc }, out = blank.map(b => ({ x0: b.x0 + X, x1: b.x1 + X, y0: b.y0 + Y, y1: b.y1 + Y }));
  const lines = [];
  for (const gl of glines) {
    const words = [];
    for (const syms of gl) {
      // letters on painted-out parts (Syriac words, footnote markers) are left out, as the built-in reader never sees them
      const keep = syms.filter(s => inside(s.b, area) && !out.some(o => inside(s.b, o)));
      if (!keep.length) continue;
      const text = keep.map(s => s.ch).join('');
      if (!/[\u0600-\u06FF0-9"'()\[\].,:;!?«»\-–]/.test(text)) continue;        // nothing Arabic: Google's guess at Syriac
      words.push({ text, bbox: { x0: Math.min(...keep.map(s => s.b.x0)) - X, x1: Math.max(...keep.map(s => s.b.x1)) - X, y0: Math.min(...keep.map(s => s.b.y0)) - Y, y1: Math.max(...keep.map(s => s.b.y1)) - Y } });
    }
    if (!words.length) continue;
    const bbox = { x0: Math.min(...words.map(w => w.bbox.x0)), x1: Math.max(...words.map(w => w.bbox.x1)), y0: Math.min(...words.map(w => w.bbox.y0)), y1: Math.max(...words.map(w => w.bbox.y1)) };
    lines.push({ bbox, words });                                               // Google gives words in reading order
  }
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0);
  return { text: lines.map(l => l.words.map(w => w.text).join(' ')).join('\n'), doubts: [], blocks: [{ paragraphs: [{ lines }] }], by: 'google' };
}
async function readAny(cv, oneLine = false) {
  if (cv.at && google.on()) {
    try { return await readGoogle(cv); }
    catch (e) { google.error = e.message || String(e); console.warn('Google Vision:', google.error, '– reading with the built-in reader'); }
  }
  return read(cv, oneLine);
}

window.ArabicOCR = { read: readAny, readLocal: read, google, opts };
})();

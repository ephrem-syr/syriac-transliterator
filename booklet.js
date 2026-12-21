/* Booklet maker: turns the pages of a printed liturgy book (Syriac column + Arabic translation, as in Madedono)
   into a list of items: title, heading, rubric (grey box), stanza, para (introduction / commentary), note (footnote).
   Syriac is read with the Serto OCR (read.js), Arabic with arabic-ocr.js. Needs pdf.js (window.pdfjsLib), read.js, arabic-ocr.js, booklet-pdf.js. */
(() => {
'use strict';
const SC = 4.2;                                   // render scale: Syriac lines come out about 105 px apart, as the OCR was trained
const O = () => window.SertoOCR, B = () => window.BookletPDF;
const syrLetters = s => (s.match(/[\u0710-\u072F]/g) || []).length;
const stripTashkil = s => s.replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();


// ---------- a rendered page ----------
async function render(page) {
  const vp = page.getViewport({ scale: SC }), cv = document.createElement('canvas');
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
    // a page drawn blank (the browser ran short of canvas memory) is drawn again
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let ink = false;
    for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 128) { ink = true; break; }
    if (ink) break;
    await new Promise(r => setTimeout(r, 300));
  }
  const v1 = page.getViewport({ scale: 1 });
  return { cv, ctx, W: v1.width, H: v1.height };
}
// box in PDF points (y up) → canvas crop; blank: list of boxes to paint white first
// a grey box's background made white (the Arabic reader is thrown by grey): grey levels stretched so the box's own grey becomes white
// k lines in one picture: cut at the emptiest row near each expected boundary
function cutBands(cv, k) {
  const c = cv.getContext('2d', { willReadFrequently: true }), { width: W, height: H } = cv, d = c.getImageData(0, 0, W, H).data;
  const ink = new Float32Array(H);
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] < 140) n++; ink[y] = n; }
  const step = H / k, cuts = [0];
  for (let i = 1; i < k; i++) {
    let best = Math.round(i * step), bv = 1e9;
    for (let y = Math.round((i - 0.3) * step); y <= Math.round((i + 0.3) * step); y++) if (ink[y] < bv) { bv = ink[y]; best = y; }
    cuts.push(best);
  }
  cuts.push(H);
  return cuts.slice(1).map((z, i) => [cuts[i], z]).filter(([a, z]) => z - a > 8);
}
function whiten(cv) {
  const c = cv.getContext('2d', { willReadFrequently: true }), im = c.getImageData(0, 0, cv.width, cv.height), d = im.data;
  const hist = new Uint32Array(256); for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
  let bg = 255, most = 0; for (let v = 120; v < 256; v++) if (hist[v] > most) { most = hist[v]; bg = v; }   // the commonest light grey
  const top = Math.max(60, bg - 18);
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, Math.round(d[i + k] * 255 / top));
  // the box's frame: rows and columns that are mostly ink are painted white
  const W = cv.width, H = cv.height, ink = (x, y) => d[(y * W + x) * 4] < 140, white = (x, y) => { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; };
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += ink(x, y); if (n > 0.6 * W) for (let x = 0; x < W; x++) white(x, y); }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += ink(x, y); if (n > 0.6 * H) for (let y = 0; y < H; y++) white(x, y); }
  c.putImageData(im, 0, 0); return cv;
}
function crop(R, x0, y0, x1, y1, blank = []) {
  const X0 = Math.max(0, Math.floor(x0 * SC)), Y0 = Math.max(0, Math.floor((R.H - y1) * SC));
  const X1 = Math.min(R.cv.width, Math.ceil(x1 * SC)), Y1 = Math.min(R.cv.height, Math.ceil((R.H - y0) * SC));
  const o = document.createElement('canvas'); o.width = Math.max(1, X1 - X0); o.height = Math.max(1, Y1 - Y0);
  const c = o.getContext('2d', { willReadFrequently: true }); c.drawImage(R.cv, X0, Y0, o.width, o.height, 0, 0, o.width, o.height);
  c.fillStyle = '#fff';
  for (const b of blank) c.fillRect(b.x0 * SC - X0, (R.H - b.y1) * SC - Y0, (b.x1 - b.x0) * SC, (b.y1 - b.y0) * SC);
  return o;
}
const grey = cv => O().fromImageData(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height));

// a picture of a box (for checking numbers by eye), kept small
function thumb(R, b, scale = 1.6) {
  const c = crop(R, b.x0, b.y0, b.x1, b.y1), o = document.createElement('canvas');
  o.width = Math.round(c.width * scale / SC); o.height = Math.round(c.height * scale / SC);
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height);
  return o.toDataURL('image/jpeg', 0.8);
}

// ---------- reading ----------
// Arabic: Waraqa's line reader, fine-tuned for printed liturgy books (arabic-ocr.js)
const readArabic = (cv, oneLine = false, digits = false) => window.ArabicOCR.read(cv, oneLine, digits);
function arText(data, markers = [], syrWords = []) {
  // lines of words; footnote markers (canvas px) go after the word they follow
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) lines.push(l);
  if (!lines.length) return stripTashkil(data.text || '');
  // Syriac words (blanked before reading) go back in at their place on the line, as ⟦…⟧
  for (const s of syrWords) {
    let best = null, bd = 1e9;
    for (const l of lines) { const bb = l.bbox, d = s.cy < bb.y0 ? bb.y0 - s.cy : s.cy > bb.y1 ? s.cy - bb.y1 : 0; if (d < bd) { bd = d; best = l; } }
    const w = { text: s.raw || `⟦${s.text}⟧`, bbox: { x0: s.cx - 1, x1: s.cx + 1, y0: 0, y1: 0 } };
    if (best && bd < 40) best.words.push(w); else lines.push({ bbox: { y0: s.cy, y1: s.cy }, words: [w] });
  }
  for (const l of lines) if (syrWords.length) l.words.sort((a, b) => b.bbox.x1 - a.bbox.x1);   // right to left
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0);
  const out = lines.map(l => ({ l, words: l.words.map(w => w.text) }));
  for (const m of markers) {
    let best = null, bd = 1e9;
    for (const o of out) { const bb = o.l.bbox, d = m.cy < bb.y0 ? bb.y0 - m.cy : m.cy > bb.y1 ? m.cy - bb.y1 : 0; if (d < bd) { bd = d; best = o; } }
    if (!best) continue;
    // in right-to-left text the marker stands just left of its word: the word with the smallest left edge right of the marker
    let k = -1, kx = 1e9;
    best.l.words.forEach((w, i) => { const x = w.left ?? w.bbox.x0; if (!w.text.startsWith('⟦') && w.text !== '♱' && x >= m.cx - 4 && x < kx) { kx = x; k = i; } });
    if (k < 0) k = best.words.length - 1;
    // punctuation read with the word but standing left of the marker comes after it
    const w = best.l.words[k], tail = w && w.left !== undefined && w.bbox.x0 < m.cx - 4 && best.words[k] === w.text ? w.text.match(/[^\p{L}\p{N}]*$/u)[0] : '';
    best.words[k] = best.words[k].slice(0, best.words[k].length - tail.length) + ` {${m.n}}` + (tail && ' ' + tail);
  }
  return tidySyr(stripTashkil(out.map(o => o.words.join(' ')).join('\n')));
}
async function readSyriacLine(R, b) {
  // one short Syriac line (a word in a heading or a box)
  let g = grey(crop(R, b.x0 - 2, b.y0, b.x1 + 2, b.y1));
  const D = g.d; let r0 = -1, r1 = -1, c0 = 1e9, c1 = -1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (D[y * g.w + x] < 150) { if (r0 < 0) r0 = y; r1 = y; if (x < c0) c0 = x; if (x > c1) c1 = x; }
  if (r0 < 0) return '';
  g = O().crop(g, Math.max(0, c0 - 10), Math.max(0, r0 - 6), Math.min(g.w, c1 + 10), Math.min(g.h, r1 + 7));
  if (g.h > 110) g = O().resize(g, Math.trunc(g.w * 110 / g.h), 110);
  return clean(await O().readLine(g, 'scans'));
}
// brackets the book put round a Syriac word are dropped: the booklet puts its own round it
// a bracket right after a Syriac word is kept when it opens words closed further on the line
const tidySyr = t => balance(t.replace(/\s[-–—]\s*(?=⟦)/g, ' ').replace(/[()\[\]﴾﴿]+\s*(?=⟦)/g, '').replace(/(⟧)\s*[()\[\]﴾﴿]+(?=([^\n]*))/g, (m, k, rest) => /^[^()⟦]*\)/.test(rest) ? k + ' (' : k + ' ').replace(/\(\s*\)|\)\s*\(/g, ' ').replace(/(^|\s)['"‘’“”]{1,2}(?=\s|$)/g, '$1').replace(/[ \t]{2,}/g, ' ').trim());
// an opened bracket the reader lost the end of is closed (before a footnote marker at the end)
function balance(t) {
  let open = 0; for (const c of t) { if (c === '(') open++; else if (c === ')' && open) open--; }
  return open ? t.replace(/(\s*(\{\d+\}\s*)*)$/, ')'.repeat(open) + '$1') : t;
}
// blessing crosses inside a Syriac line: the line was read with them painted out, so each goes back in as ♱
// at the word nearest its place (words spread evenly over the line, right to left)
function putCrosses(t, gs, l) {
  if (!gs.length || !t) return t;
  const words = t.split(' '), span = Math.max(1, l.x1 - l.x0);
  const at = gs.map(g => Math.round((l.x1 - (g.x + g.w / 2)) / span * words.length)).sort((a, b) => b - a);
  for (const k of at) words.splice(Math.max(0, Math.min(words.length, k)), 0, '♱');
  return words.join(' ');
}
const digits = t => t.replace(/[\u0660-\u0669]/g, c => c.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, c => c.charCodeAt(0) - 0x6F0);
const arLetters = t => (String(t).match(/[\u0621-\u064A]/g) || []).length;
// text the reader could not make sense of (a diagram, a table): mostly not words
function unreadable(t) {
  const toks = String(t).replace(/⟦[^⟧]*⟧|\{\d+\}/g, ' ').split(/\s+/).filter(Boolean);
  if (toks.length < 4) return false;
  const words = toks.filter(w => /^[«"(]?[\u0621-\u064A]{2,}[».,،:؛!؟")]*$/.test(w)).length;
  return words / toks.length < 0.45;
}
const clean = t => t.replace(/[♰♱✠+†\u0640]/g, '').replace(/\s+/g, ' ').trim();

// ---------- one page ----------
async function readPage(pdf, n, log = () => {}) {
  const page = await pdf.getPage(n), OPS = window.pdfjsLib.OPS;
  const lines = await B().pageLines(page, OPS), shapes = await B().shapes(page, OPS), R = await render(page);
  const { W, H } = R, items = [];
  const imgs = shapes.filter(s => s.img && s.x1 - s.x0 > 1.5 && s.y1 - s.y0 > 4);
  const rects = shapes.filter(s => !s.img);
  // a picture whose line runs on under a hymn's Syriac column belongs to a full-width text, not to the hymn's Arabic
  const wide = (i, z) => (i.y0 + i.y1) / 2 < z.bottom && imgs.some(j => (j.x0 + j.x1) / 2 > z.x0 + 4 && (j.x0 + j.x1) / 2 < z.x1 - 4 && Math.min(i.y1, j.y1) - Math.max(i.y0, j.y0) > 0.5 * Math.min(i.y1 - i.y0, j.y1 - j.y0));
  // the upright sides of a framed box: painted out before reading, or the reader takes them for brackets
  const thin = rects.filter(r => r.x1 - r.x0 < 2.5 && r.y1 - r.y0 > 15).map(r => ({ x0: r.x0 - 0.8, x1: r.x1 + 0.8, y0: r.y0 - 0.8, y1: r.y1 + 0.8 }));
  // running header: a text line near the top in a small size; everything above it (and the page number) is skipped
  const head = lines.filter(l => l.y > H * 0.85 && l.size < 15 && l.runs.some(r => r.script === 'ar')).sort((a, b) => a.y - b.y)[0];
  const topY = head ? head.y - 4 : H - 50;
  const inPage = b => { const cy = (b.y0 + b.y1) / 2; return cy < topY && cy > 62; };

  // footnote rule: a short thin line in the lower half; boxes: wide filled rectangles (merged)
  const boxes = [];
  for (const r of rects.filter(r => r.y1 - r.y0 > 8 && r.x1 - r.x0 > 200).sort((a, b) => b.y1 - a.y1)) {
    const b = boxes.find(b => r.y1 >= b.y0 - 3 && r.y0 <= b.y1 + 3);
    if (b) { b.y0 = Math.min(b.y0, r.y0); b.y1 = Math.max(b.y1, r.y1); b.x0 = Math.min(b.x0, r.x0); b.x1 = Math.max(b.x1, r.x1); } else boxes.push({ ...r });
  }
  const inBox = (y) => boxes.find(b => y >= b.y0 - 1 && y <= b.y1 + 1);
  // footnote rule: the lowest thin line in the lower half that is not the edge of a box
  const rule = rects.filter(r => r.y1 - r.y0 < 2.5 && r.x1 - r.x0 > 60 && r.y0 < H * 0.55 && !boxes.some(b => r.y0 >= b.y0 - 3 && r.y0 <= b.y1 + 3)).sort((a, b) => a.y0 - b.y0)[0];
  const ruleY = rule ? rule.y0 : -1;

  // Syriac column: lines with real letters in the right part of the page, outside boxes and notes
  // only the Syriac runs in the right part of a line count (a Syriac word in the Arabic column may share the line);
  // a column line has no Arabic to its right (unlike a Syriac word inside an Arabic sentence)
  const arRight = (l, x1) => imgs.some(i => i.x0 > x1 + 2 && (i.y0 + i.y1) / 2 > l.y - 0.4 * l.size && (i.y0 + i.y1) / 2 < l.y + 0.9 * l.size)
    || lines.some(m => m !== l && Math.abs(m.y - l.y) < 0.5 * l.size && m.runs.some(r => r.script === 'ar' && r.x0 > x1));
  const colPart = l => {
    const runs = l.runs.filter(r => r.script === 'syr' && r.x0 > W * 0.38);
    if (!runs.length) return null;
    const x0 = Math.min(...runs.map(r => r.x0)), x1 = Math.max(...runs.map(r => r.x1));
    return { ...l, runs, gs: l.gs.filter(g => g.x >= x0 - 1), x0, x1, src: l };
  };
  const colLines = lines.map(colPart).filter(l => l && syrLetters(l.runs.map(r => r.text).join('')) >= 4
    && l.y > ruleY + 4 && !inBox(l.y) && l.y < topY && !arRight(l, l.x1));
  // column lines start at the column's right edge (Syriac runs right to left); a Syriac word inside a heading does not
  const colRight = colLines.length ? Math.max(...colLines.map(l => l.x1)) : 0;
  for (let i = colLines.length - 1; i >= 0; i--) if (colLines[i].x1 < colRight - 25) colLines.splice(i, 1);
  colLines.sort((a, b) => b.y - a.y);
  const zones = [];
  for (const l of colLines) {
    const z = zones[zones.length - 1];
    if (z && z.lines[z.lines.length - 1].y - l.y < 2.4 * l.size) z.lines.push(l); else zones.push({ lines: [l] });
  }
  // short lines (the end of a stanza) and lines between: any Syriac line in the column's span that lies inside a zone or just below it
  const colX0 = colLines.length ? Math.min(...colLines.map(l => l.x0)) : 0;
  for (const l0 of lines) {
    const l = colPart(l0);
    if (!l || colLines.some(c => c.src === l0) || l.x0 < colX0 - 6 || arRight(l, l.x1) || l.y >= topY || l.y < ruleY + 4 || inBox(l.y)) continue;
    if (syrLetters(l.runs.map(r => r.text).join('')) < 2) continue;
    const sz = zones.length ? zones[0].lines[0].size : 20, atEdge = l.x1 >= colRight - 25;
    const z = zones.find(z => l.y <= z.lines[0].y && l.y >= z.lines[z.lines.length - 1].y - 1.6 * sz)
      || (atEdge && zones.find(z => l.y > z.lines[0].y && l.y <= z.lines[0].y + 1.6 * sz));
    if (z) { z.lines.push(l); z.lines.sort((a, b) => b.y - a.y); }
  }
  for (const z of zones) {
    const s = z.lines[0].size;
    z.top = z.lines[0].y + 0.95 * s; z.bottom = z.lines[z.lines.length - 1].y - 0.6 * s;
    z.arBottom = z.bottom - 1.3 * s;   // the Arabic beside the column often runs one line further
    z.x0 = Math.min(...z.lines.map(l => l.x0)) - 3; z.x1 = Math.max(...z.lines.map(l => l.x1)) + 3;
  }
  // ... but not into the next zone down: that line of Arabic belongs to the stanza beside it
  for (const z of zones) {
    const below = zones.filter(o => o !== z && o.lines[0].y < z.lines[z.lines.length - 1].y).map(o => o.lines[0].y + 0.9 * o.lines[0].size);
    if (below.length) z.arBottom = Math.max(z.arBottom, Math.max(...below));
  }
  const inZone = y => zones.find(z => y <= z.top && y >= z.bottom);

  // small numbers in the text layer, digit by digit (a number may share its line with a word)
  const smallNums = l => {
    const out = []; let cur = null;
    for (const g of l.gs) {
      if (/^[0-9]$/.test(g.ch) && g.size < 10.5) { if (cur && g.x - cur.x1 < 0.6 * g.size) { cur.t += g.ch; cur.x1 = g.x + g.w; } else { cur = { t: g.ch, x0: g.x, x1: g.x + g.w, y: g.y, size: g.size }; out.push(cur); } }
      else if (g.ch !== ' ') cur = null;
    }
    return out.filter(c => c.t.length <= 3);
  };
  const noteNums = [];
  for (const l of lines) if (l.y < ruleY && l.y > 62) for (const c of smallNums(l)) noteNums.push({ n: +c.t, y: c.y, x0: c.x0, x1: c.x1, size: c.size });
  const hs = imgs.map(i => i.y1 - i.y0).sort((a, b) => a - b), medH = hs[Math.floor(hs.length / 2)] || 20;
  // some books draw the footnote numbers as small raised pictures (Arabic numerals) instead: read them
  if (!noteNums.length && ruleY > 0) {
    const below = imgs.filter(i => (i.y0 + i.y1) / 2 < ruleY && (i.y0 + i.y1) / 2 > 62);
    const found = [];
    for (const i of below) {
      const h = i.y1 - i.y0;
      if (h >= 0.75 * medH || i.x1 - i.x0 > 30) continue;
      // the note's first line: the word pictures beside the number, a little lower
      const line = below.filter(o => o !== i && o.y1 - o.y0 > h && o.y0 < i.y0 && o.y1 > i.y0 - 0.2 * h && o.x0 < i.x0);
      if (!line.length) continue;
      const lineX1 = Math.max(...line.map(o => o.x1)), lineY1 = Math.max(...line.map(o => o.y1));
      if (i.x1 < lineX1 - 1 || i.x0 < lineX1 - 0.6 * (i.x1 - i.x0) - 3) continue;   // at the right-hand start of the line
      if (i.y1 < lineY1 - 1) continue;                                              // raised
      const r = await readArabic(crop(R, i.x0 - 1.5, i.y0 - 1.5, i.x1 + 1.5, i.y1 + 1.5), true, true);
      const t = digits(r.text || '').match(/^\s*(\d{1,3})\s*$/);
      if (t) found.push({ n: +t[1], y: i.y0, x0: i.x0, x1: i.x1, size: h, img: true });
    }
    // the notes of a page are numbered one after another: keep the longest such run
    found.sort((a, b) => b.y - a.y);
    let best = [];
    for (let k = 0; k < found.length; k++) {
      const run = [found[k]];
      for (let j = k + 1; j < found.length; j++) if (found[j].n === run[run.length - 1].n + 1) run.push(found[j]);
      if (run.length > best.length) best = run;
    }
    noteNums.push(...best);
  }
  // footnote markers: small digits from the text layer (not page numbers, not inside notes)
  const markers = [];
  for (const l of lines) if (l.y > ruleY + 2 && l.y < topY && l.y > 62) for (const c of smallNums(l)) markers.push({ n: +c.t, x0: c.x0, x1: c.x1, y: c.y, size: c.size });
  // markers drawn as small raised pictures: lower than the word pictures around them
  for (const i of imgs) {
    const h = i.y1 - i.y0, cy = (i.y0 + i.y1) / 2;
    if (i.x1 - i.x0 >= 30 || cy <= ruleY + 2 || cy >= topY || cy <= 62) continue;
    // smaller than the words of its line and level with their top (raised)
    const line = imgs.filter(o => o !== i && o.y0 < cy && o.y1 > cy && o.y1 - o.y0 > h);
    const lineH = line.length ? Math.max(...line.map(o => o.y1 - o.y0)) : medH, lineTop = line.length ? Math.max(...line.map(o => o.y1)) : i.y1;
    if (h < 0.75 * Math.min(lineH, Math.max(medH, lineH)) && i.y1 >= lineTop - 0.25 * lineH)
      markers.push({ n: 0, x0: i.x0, x1: i.x1, y: i.y0, size: h, img: true });
  }
  // number them in reading order against the notes at the foot of the page
  if (markers.some(m => m.img)) {
    markers.sort((a, b) => (Math.abs(a.y - b.y) > 6 ? b.y - a.y : b.x1 - a.x1));
    const nums = noteNums.map(x => x.n).sort((a, b) => a - b);
    markers.forEach((m, k) => { if (k < nums.length) m.n = nums[k]; });
    for (let k = markers.length - 1; k >= 0; k--) if (!markers[k].n) markers.splice(k, 1);
  }
  const markersIn = (y0, y1, x0 = -1, x1 = 1e9) => markers.filter(m => m.y >= y0 - 2 && m.y <= y1 + 6 && m.x1 >= x0 && m.x0 <= x1);
  const syrPx = (ps, b) => ps.filter(p => p.syrText).map(p => ({ text: p.syrText, cx: (p.x0 + p.x1) / 2 * SC - Math.floor(b.x0 * SC), cy: (H - (p.y0 + p.y1) / 2) * SC - Math.floor((H - b.y1) * SC) }));
  const toPx = (m, b) => ({ n: m.n, cx: (m.x0 + m.x1) / 2 * SC - Math.floor(b.x0 * SC), cy: (H - m.y) * SC - Math.floor((H - b.y1) * SC) });

  // ---- stanzas in each column zone ----
  for (const z of zones) {
    log(`page ${n}: reading the Syriac column`);
    // crosses in the Syriac column: one at the start of a line starts a stanza; the others are blessing crosses inside the text.
    // Both are painted out (the reader takes a cross for ܛ); the blessing crosses go back in as ♱ by their place on the line
    const colX = g => g.x >= z.x0 - 4;
    const isStart = (l, g) => g.x + g.w >= l.x1 - 1.2 * l.size;
    const crossBox = g => ({ x0: g.x - 1.5, x1: g.x + g.w + 1.5, y0: g.y - 0.35 * g.size, y1: g.y + 0.95 * g.size });
    const crosses = z.lines.flatMap(l => l.gs.filter(g => g.ch === '\uFFFC' && colX(g)).map(crossBox));
    // Arabic beside the Syriac (in this kind of book always a picture, e.g. a speaker's name) that reaches into the column is
    // painted out too, or its edge is read as Syriac letters
    const arEdge = imgs.filter(i => i.x1 > z.x0 && i.x0 < z.x1 && i.y1 > z.bottom && i.y0 < z.top).map(i => ({ ...i, x1: i.x1 - 0.8 }));
    const cv = crop(R, z.x0, z.bottom, z.x1, z.top, [...crosses, ...arEdge]);
    const { lines: ocr } = O().cutLines(grey(cv));
    const texts = new Map();
    for (const L of ocr) {
      const y = z.top - L.y / SC;
      let best = null, bd = 1e9;
      for (const l of z.lines) { const d = Math.abs(l.y + 0.25 * l.size - y); if (d < bd) { bd = d; best = l; } }
      if (best && bd < 0.9 * best.size) texts.set(best, ((texts.get(best) || '') + ' ' + await O().readLine(L, 'scans')).trim());
    }
    // group into stanzas: a cross starts one, ܀ ends one
    const stanzas = []; let cur = null;
    for (const l of z.lines) {
      const cross = l.gs.some(g => g.ch === '\uFFFC' && colX(g) && isStart(l, g));
      if (!cur || cross || cur.ended) { cur = { lines: [], cross, cont: !cross && !stanzas.length }; stanzas.push(cur); }
      cur.lines.push(l);
      const t = texts.get(l) || '';
      if (/[܀]\s*$/.test(t)) cur.ended = true;
    }
    // Arabic translation beside each stanza
    for (const s of stanzas) {
      // the lines with letters: dots under one line or vowels over the next can make a "line" of their own between stanzas
      const lettered = s.lines.filter(l => (texts.get(l) || '').trim()), first = lettered[0] || s.lines[0], lastL = lettered[lettered.length - 1] || s.lines[s.lines.length - 1];
      const sz = first.size, top = first.y + 0.9 * sz;
      const bottom = s === stanzas[stanzas.length - 1] ? z.arBottom : lastL.y - 0.55 * sz;
      // an instruction box below the hymn is not its translation
      const left = imgs.filter(i => (i.x0 + i.x1) / 2 < z.x0 && (i.y0 + i.y1) / 2 > ruleY + 2 && !inBox((i.y0 + i.y1) / 2) && (i.y0 + i.y1) / 2 <= top && (i.y0 + i.y1) / 2 >= bottom && !wide(i, z));
      let ar = '', thumbUrl = '';
      const mk = markersIn(bottom, top);
      if (left.length) {
        const b = { x0: Math.min(...left.map(i => i.x0)) - 2, x1: Math.max(...left.map(i => i.x1)) + 2, y0: Math.min(...left.map(i => i.y0)) - 1, y1: Math.max(...left.map(i => i.y1)) + 1 };
        log(`page ${n}: reading the Arabic beside a stanza`);
        const arCross = lines.flatMap(l => l.gs.filter(g => g.ch === '\uFFFC' && g.x + g.w < z.x0 && g.y >= b.y0 - 2 && g.y <= b.y1));
        const mkL = mk.filter(m => m.x1 < z.x0);   // the reference numbers are painted out and put back as {n}
        ar = arText(await readArabic(crop(R, b.x0, b.y0, b.x1, b.y1, [...arCross.map(crossBox), ...mkL.map(m => ({ x0: m.x0 - 0.5, x1: m.x1 + 0.5, y0: m.y - 1, y1: m.y + m.size }))])), mkL.map(m => toPx(m, b)),
          arCross.map(g => ({ raw: '♱', cx: (g.x + g.w / 2) * SC - Math.floor(b.x0 * SC), cy: (H - (g.y + 0.3 * g.size)) * SC - Math.floor((H - b.y1) * SC) })));
        thumbUrl = thumb(R, b, 1.2);
      }
      const syr = s.lines.map(l => putCrosses(clean(texts.get(l) || ''), l.gs.filter(g => g.ch === '\uFFFC' && colX(g) && !isStart(l, g)), l)).filter(Boolean);
      if (!syr.length) continue;
      items.push({ kind: 'stanza', page: n, y: top, cross: s.cross, cont: s.cont, ended: !!s.ended, syr, ar, img: thumbUrl, notes: mk.map(m => m.n) });
    }
  }

  // ---- everything else: rows of Arabic pictures, text-layer headings, Syriac words among them ----
  const free = b => {
    const cy = (b.y0 + b.y1) / 2;
    if (!inPage(b) || cy <= ruleY || inZone(cy)) return false;
    return !zones.some(z => cy < z.bottom && cy >= z.arBottom && (b.x0 + b.x1) / 2 < z.x0 && !inBox(cy) && !wide(b, z));
  };
  const rows = [];
  const addRow = (b, what) => {
    const bx = inBox((b.y0 + b.y1) / 2);
    // the same line: the two overlap by a good part of the smaller one (lines of a paragraph can touch by a few points)
    const same = r => Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0) > 0.45 * Math.min(b.y1 - b.y0, r.y1 - r.y0);
    const r = rows.find(r => same(r) && inBox((r.y0 + r.y1) / 2) === bx);
    if (r) { r.x0 = Math.min(r.x0, b.x0); r.x1 = Math.max(r.x1, b.x1); r.y0 = Math.min(r.y0, b.y0); r.y1 = Math.max(r.y1, b.y1); r.parts.push({ ...b, what }); }
    else rows.push({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, parts: [{ ...b, what }] });
  };
  for (const i of imgs) if (free(i)) addRow(i, 'img');
  // the vowel marks above a Syriac line can come out as a line of their own: they are left to the line they belong to
  const syrRuns = lines.flatMap(l => l.runs.filter(r => r.script === 'syr').map(r => ({ l, r })));
  const vowelsOnly = (l, r) => syrRuns.some(o => o.r !== r && o.l.y < l.y && l.y - o.l.y < 0.8 * o.l.size && Math.min(r.x1, o.r.x1) - Math.max(r.x0, o.r.x0) > 0.5 * (r.x1 - r.x0) && syrLetters(o.r.text) > syrLetters(r.text));
  for (const l of lines) {
    if (l.y >= topY || l.y < 62 || l.y < ruleY || inZone(l.y)) continue;
    for (const r of l.runs) {
      if (r.script === 'syr' && vowelsOnly(l, r)) continue;
      const b = { x0: r.x0, x1: r.x1, y0: l.y - 0.25 * l.size, y1: l.y + 0.8 * l.size };
      if (r.script === 'ar') addRow(b, { ar: r.text, size: l.size });
      else if (r.script === 'syr' && syrLetters(r.text) >= 2) addRow({ ...b, y0: l.y - 0.45 * l.size, y1: l.y + 1.05 * l.size }, 'syr');
    }
  }
  // repeat merging (rows may now overlap)
  rows.sort((a, b) => b.y1 - a.y1);
  const blocks = [];
  for (const r of rows) {
    const box = inBox((r.y0 + r.y1) / 2), h = r.y1 - r.y0, last = blocks[blocks.length - 1];
    const textHead = r.parts.some(p => p.what && p.what.ar && p.what.size >= 13.5);
    const lh = last ? last.rows[last.rows.length - 1].y1 - last.rows[last.rows.length - 1].y0 : 0;
    if (last && last.box === box && !textHead && !last.textHead && last.y0 - r.y1 < 0.55 * h && Math.abs(h - lh) < 0.22 * Math.max(h, lh)) { last.rows.push(r); last.y0 = Math.min(last.y0, r.y0); last.x0 = Math.min(last.x0, r.x0); last.x1 = Math.max(last.x1, r.x1); }
    else blocks.push({ box, textHead, rows: [r], x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1 });
  }
  if (window.__dbg) window.__dbg[n] = { cols: colLines.map(l => Math.round(l.y) + ':' + Math.round(l.x0) + '-' + Math.round(l.x1)), zones: zones.map(z => [z.bottom, z.top].map(Math.round).join('-')), markers: markers.map(m => m.n + '@' + Math.round(m.x0) + ',' + Math.round(m.y)), notes: noteNums.map(x => x.n), rows: rows.map(r => [r.y0, r.y1, r.x0, r.x1].map(Math.round).join(',')), blocks: blocks.map(b => [b.y0, b.y1, b.rows.length, !!b.box, b.textHead].join(',')) };
  // a numbered section heading at the start of a line, e.g. "٧– تبريك الجهات"
  const NUMHEAD = /^\s*[0-9\u0660-\u0669]{1,2}\s*[-–—]\s*\S/;
  for (const b of blocks) {
    const parts = b.rows.flatMap(r => r.parts);
    const syrParts = parts.filter(p => p.what === 'syr');
    for (const p of syrParts) p.syrText = await readSyriacLine(R, p);
    // the block in pieces: normally one, but a numbered heading inside it starts a new piece
    const pieces = [];
    if (b.textHead) {
      const mk = markersIn(b.y0, b.y1, b.x0, b.x1);
      pieces.push({ ar: tidySyr(parts.filter(p => (p.what && p.what.ar) || (p.what === 'syr' && p.syrText)).sort((a, c) => c.x1 - a.x1).map(p => p.what === 'syr' ? `⟦${p.syrText}⟧` : p.what.ar).join(' ')) + mk.map(m => ` {${m.n}}`).join(''),
        notes: mk.map(m => m.n), y0: b.y0, y1: b.y1, rows: b.rows.length, img: '' });
    } else {
      log(`page ${n}: reading Arabic text`);
      // line by line: the rows are already the lines of the text, and the reader is surest with one line at a time
      const lines = [];
      for (const row of b.rows) {
        const tall = row.y1 - row.y0 > 1.8 * medH;
        const bb = { x0: b.x0 - 3, x1: b.x1 + 3, y0: row.y0 - 1, y1: row.y1 + 1 };
        const mk = markersIn(row.y0, row.y1, b.x0, b.x1).filter(m => (m.y + m.size / 2) >= row.y0 - 2 && m.y <= row.y1);
        const sy = syrParts.filter(p => (p.y0 + p.y1) / 2 >= row.y0 && (p.y0 + p.y1) / 2 <= row.y1);
        const cv = crop(R, bb.x0, bb.y0, bb.x1, bb.y1, [...thin, ...sy, ...mk.map(m => ({ x0: m.x0 - 0.5, x1: m.x1 + 0.5, y0: m.y - 1, y1: m.y + m.size }))]);
        if (b.box) whiten(cv);
        // a picture holding several lines is cut at the gaps between them, each line read on its own
        const k = tall ? Math.round((row.y1 - row.y0) / medH) : 1;
        const bands = k > 1 ? cutBands(cv, k) : [[0, cv.height]];
        for (const [a, z] of bands) {
          const yTop = bb.y1 - a / SC, yBot = bb.y1 - z / SC;   // page coordinates of this line
          const part = document.createElement('canvas'); part.width = cv.width; part.height = z - a;
          part.getContext('2d').drawImage(cv, 0, a, cv.width, z - a, 0, 0, cv.width, z - a);
          const pb = { ...bb, y0: yBot, y1: yTop };
          const mk2 = mk.filter(m => m.y + m.size / 2 <= yTop && m.y + m.size / 2 >= yBot - 2), sy2 = sy.filter(p => (p.y0 + p.y1) / 2 <= yTop && (p.y0 + p.y1) / 2 >= yBot);
          const t = arText(await readArabic(part, true), mk2.map(m => toPx(m, pb)), syrPx(sy2, pb));
          lines.push({ t, notes: mk2.map(m => m.n), y0: Math.max(row.y0, yBot), y1: Math.min(row.y1, yTop) });
        }
      }
      let cur = null;
      // a numbered list (three or more numbered lines, as in a table of the rite's parts): one item per piece, none a heading
      const numbered = lines.filter(l => NUMHEAD.test(l.t)).length, list = numbered >= 3 && numbered * 2 >= lines.length;
      lines.forEach((l, k) => {
        if (list) { if (!cur || NUMHEAD.test(l.t)) { cur = { lines: [], list: true }; pieces.push(cur); } cur.lines.push(l); return; }
        const head = (k > 0 || lines.length > 1) && !b.box && NUMHEAD.test(l.t) && l.t.length < 70;
        if (!cur || head || (cur.head && k > 0)) { cur = { lines: [], head }; pieces.push(cur); }
        cur.lines.push(l);
      });
      for (const p of pieces) {
        p.ar = p.lines.map(l => l.t).join('\n'); p.notes = p.lines.flatMap(l => l.notes);
        p.y0 = Math.min(...p.lines.map(l => l.y0)); p.y1 = Math.max(...p.lines.map(l => l.y1)); p.rows = p.lines.length;
        p.img = thumb(R, { x0: b.x0 - 3, x1: b.x1 + 3, y0: p.y0 - 2, y1: p.y1 + 2 });
      }
    }
    for (const p of pieces) {
      let ar = p.ar.replace(/[\u200E\u200F\u202A-\u202E]/g, '');
      let kind = b.box ? 'rubric' : b.textHead || p.head ? 'heading' : 'para';
      if (kind === 'para' && !p.list && p.rows === 1 && /^\s*\S{0,3}\s*[-–—]/.test(ar)) kind = 'heading';
      if (kind === 'heading') ar = ar.replace(/^[\s\u064B-\u0652]+/, '');   // a stray vowel mark before the first letter
      if (kind === 'heading') for (let k = 0; k < 2; k++) ar = ar.replace(/^\s*[^\s⟦]{0,3}\s*[-–—]\s*/, '').replace(/^\s*[0-9\u0660-\u0669]{1,2}\s*[\/.]?\s+/, '');   // the book's numbering; the booklet numbers its own sections
      if (kind === 'para' && !p.list && p.rows === 1 && !/^\s*[^\s:⟦]+\s*:/.test(ar) && ar.length < 40 && b.x1 - b.x0 < (W - 110) * 0.6) kind = 'heading';
      if (arLetters(ar) < 2 && !/⟦/.test(ar)) continue;   // a stray mark, nothing to read
      items.push({ kind, page: n, y: p.y1, ar, syr: [], unread: unreadable(ar), img: p.img || '', notes: p.notes || [], size: b.textHead ? Math.max(...parts.filter(q => q.what && q.what.size).map(q => q.what.size)) : 0 });
    }
  }

  // ---- footnotes ----
  if (ruleY > 0) {
    noteNums.sort((a, b) => b.y - a.y);
    const below = imgs.filter(i => (i.y0 + i.y1) / 2 < ruleY && (i.y0 + i.y1) / 2 > 62);
    const syrNote = lines.filter(l => l.y < ruleY && l.y > 62).flatMap(l => l.runs.filter(r => r.script === 'syr' && syrLetters(r.text) >= 2).map(r => ({ x0: r.x0, x1: r.x1, y0: l.y - 0.45 * l.size, y1: l.y + 1.05 * l.size })));
    for (let k = 0; k < noteNums.length; k++) {
      const top = noteNums[k].y + noteNums[k].size * 1.6, bot = k + 1 < noteNums.length ? noteNums[k + 1].y + noteNums[k + 1].size * 1.6 : 62;
      const pics = below.filter(i => (i.y0 + i.y1) / 2 <= top && (i.y0 + i.y1) / 2 > bot);
      const sy = syrNote.filter(s => (s.y0 + s.y1) / 2 <= top && (s.y0 + s.y1) / 2 > bot);
      const all = [...pics, ...sy];
      let ar = '', img = '';
      if (pics.length) {
        const bb = { x0: Math.min(...all.map(i => i.x0)) - 2, x1: Math.min(W, Math.max(...all.map(i => i.x1)) + 2), y0: Math.min(...all.map(i => i.y0)) - 1, y1: Math.max(...all.map(i => i.y1)) + 1 };
        log(`page ${n}: reading footnote ${noteNums[k].n}`);
        for (const s2 of sy) s2.syrText = await readSyriacLine(R, s2);
        // the note's own number (text layer) is painted out: the Arabic reader would take it for part of the text
        const nb = { x0: noteNums[k].x0 - 0.5, x1: noteNums[k].x1 + 0.5, y0: noteNums[k].y - 1, y1: noteNums[k].y + noteNums[k].size };
        ar = arText(await readArabic(crop(R, bb.x0, bb.y0, bb.x1, bb.y1, [...sy, nb])), [], syrPx(sy, bb));
        img = thumb(R, bb);
      }
      if (!pics.length) for (const s2 of sy) { const t = await readSyriacLine(R, s2); if (t) ar += (ar ? ' ' : '') + `⟦${t}⟧`; }
      const syr = [];
      items.push({ kind: 'note', page: n, y: noteNums[k].y, n: noteNums[k].n, ar, syr, img });
    }
  }

  // a reference number drawn inside the picture of its word comes out stuck to the word ("فوس٨١"):
  // digits right after a word that are one of this page's footnote numbers become the reference
  const pageNotes = new Set(noteNums.map(x => x.n));
  if (pageNotes.size) for (const it of items) {
    if (it.kind === 'note' || !it.ar) continue;
    it.ar = it.ar.replace(/([\u0621-\u064A.،؛:»"”)])([\u0660-\u0669\u06F0-\u06F9]{1,3})(?=[\s.،؛:]|$)/g, (m, pre, d) => {
      const v = +digits(d);
      if (!pageNotes.has(v)) return m;
      if ((it.notes || []).includes(v)) return pre;   // already found as its own picture
      (it.notes = it.notes || []).push(v); return `${pre} {${v}}`;
    });
  }
  R.cv.width = R.cv.height = 0; page.cleanup();   // give the page's memory back at once
  // page order: top to bottom, notes last
  items.sort((a, b) => (a.kind === 'note') - (b.kind === 'note') || b.y - a.y);
  return items;
}

// ---------- the whole book ----------
async function readBook(pdf, { from = 1, to = pdf.numPages, log = () => {}, onPage = () => {} } = {}) {
  const all = [];
  for (let n = from; n <= to; n++) {
    log(`page ${n} of ${to}`);
    const items = await readPage(pdf, n, log);
    all.push(...items); onPage(n, items);
  }
  // join stanzas that run on from the previous page
  const out = [];
  for (const it of all) {
    const prev = [...out].reverse().find(x => x.kind !== 'note');
    if (it.kind === 'stanza' && it.cont && prev && prev.kind === 'stanza' && !prev.ended) {
      prev.syr.push(...it.syr); prev.ar = [prev.ar, it.ar].filter(Boolean).join('\n'); prev.ended = it.ended; prev.notes.push(...it.notes);
      prev.img2 = it.img; continue;
    }
    out.push(it);
  }
  // a paragraph that runs on to the next page
  for (let i = out.length - 1; i > 0; i--) {
    const it = out[i]; if (it.kind !== 'para') continue;
    let j = i - 1; while (j >= 0 && out[j].kind === 'note') j--;
    const p = out[j];
    if (p && p.kind === 'para' && p.page === it.page - 1 && !/[.!؟?:»"”)]\s*(\{\d+\})?\s*$/.test(p.ar)) {
      p.ar = p.ar + ' ' + it.ar; p.notes.push(...it.notes); p.img2 = it.img; out.splice(i, 1);
    }
  }
  // the first big heading on the first page is the title
  const t = out.find(i => i.kind === 'heading' && i.size >= 20);
  if (t) t.kind = 'title';
  out.forEach((it, i) => { it.id = i + 1; });
  return out;
}

window.Booklet = { readBook, readPage, SC };
})();

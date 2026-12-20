/* Reads the text layer of a PDF page glyph by glyph (pdf.js operator list), so Arabic ligatures keep their letters in order.
   Returns lines: {y, size, x0, x1, runs:[{x0,x1,script,text,glyphs}]}. Coordinates are PDF points, y up. */
(() => {
'use strict';
const SYRFONT = /ephrem|meltho|serto|estrangel|syriani|syriac|edessa|nisibin|mardin|jerusalem|urhoy|kharput|malankara|midyat|batnan|talada|qenneshrin|antioch|goznia|mosul|turabdin|nasrani|madnhaya|adiabene|ctesiphon|karshon/i;
const isSyr = c => /[\u0700-\u074F]/.test(c), isAr = c => /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(c);
const scriptOf = s => (isSyr(s) ? 'syr' : isAr(s) ? 'ar' : /[A-Za-z]/.test(s) ? 'lat' : /\d|[\u0660-\u0669]/.test(s) ? 'num' : 'neutral');

async function glyphs(page, OPS) {
  const ol = await page.getOperatorList(), out = [];
  let font = null, size = 12, cs = 0, ws = 0, hs = 1, rise = 0, leading = 0;
  let tm = [1, 0, 0, 1, 0, 0], lm = [1, 0, 0, 1, 0, 0];
  let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  const fonts = {};
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    switch (fn) {
      case OPS.save: stack.push(ctm); break;
      case OPS.restore: ctm = stack.pop() || ctm; break;
      case OPS.transform: ctm = mul(a, ctm); break;
      case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; lm = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setFont: {
        size = a[1];
        if (!(a[0] in fonts)) { try { fonts[a[0]] = page.commonObjs.get(a[0]); } catch { fonts[a[0]] = null; } }
        font = fonts[a[0]]; break;
      }
      case OPS.setCharSpacing: cs = a[0]; break;
      case OPS.setWordSpacing: ws = a[0]; break;
      case OPS.setHScale: hs = a[0] / 100; break;
      case OPS.setTextRise: rise = a[0]; break;
      case OPS.setLeading: leading = a[0]; break;
      case OPS.setTextMatrix: tm = (a.length === 6 ? a : a[0]).slice(); lm = tm.slice(); break;
      case OPS.moveText: lm = mul([1, 0, 0, 1, a[0], a[1]], lm); tm = lm.slice(); break;
      case OPS.setLeadingMoveText: leading = -a[1]; lm = mul([1, 0, 0, 1, a[0], a[1]], lm); tm = lm.slice(); break;
      case OPS.nextLine: lm = mul([1, 0, 0, 1, 0, -leading], lm); tm = lm.slice(); break;
      case OPS.showText: case OPS.showSpacedText: {
        const fm = (font && font.fontMatrix) ? font.fontMatrix[0] : 0.001, name = font ? font.name || '' : '';
        for (const g of a[0]) {
          if (typeof g === 'number') { tm = mul([1, 0, 0, 1, -g * size / 1000 * hs, 0], tm); continue; }
          if (!g) continue;
          const w = g.width * fm * size, adv = (w + cs + (g.isSpace ? ws : 0)) * hs;
          const m = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm), sz = size * Math.hypot(m[0], m[1]) ;
          if (/wingding|dingbat|symbol/i.test(name)) { if (g.width > 0) out.push({ x: m[4], y: m[5], w: w * Math.hypot(m[0], m[1]), size: sz, ch: '\uFFFC', font: name }); }
          // a cross written as a character: ÷ in the Syriac fonts (Ephrem, Meltho…), or one of the cross signs
          else if (g.unicode && (/^[♰♱✠✝✞†]$/.test(g.unicode) || (g.unicode === '÷' && SYRFONT.test(name)))) out.push({ x: m[4], y: m[5], w: w * Math.hypot(m[0], m[1]), size: sz, ch: '\uFFFC', font: name });
          else if (g.unicode && !g.unicode.trim()) out.push({ x: m[4], y: m[5], w: w * Math.hypot(m[0], m[1]), size: sz, ch: ' ', font: name });
          else if (g.unicode) out.push({ x: m[4], y: m[5], w: w * Math.hypot(m[0], m[1]) / 1 * (1), size: sz, ch: g.unicode, font: name });
          else if (!g.unicode && g.fontChar) out.push({ x: m[4], y: m[5], w: w * Math.hypot(m[0], m[1]), size: sz, ch: '\uFFFC', font: name });   // symbol without text (a cross)
          tm = mul([1, 0, 0, 1, adv, 0], tm);
        }
        break;
      }
    }
  }
  return out;
}

// logical order for a right-to-left run whose glyphs are sorted left to right
function rtlText(gs) {
  // a space wherever two glyphs stand apart (Word places each word on its own)
  const v = [];
  const mark = c => /^[\u064B-\u065F\u0670\u0730-\u074A\u0300-\u036F]+$/.test(c);
  let prev = null;
  for (const g of gs) {
    if (prev && !mark(g.ch) && g.ch !== ' ' && prev.ch !== ' ' && g.x - (prev.x + prev.w) > 0.2 * Math.max(g.size, prev.size)) v.push({ ch: ' ' });
    v.push(g); if (!mark(g.ch)) prev = g;
  }
  const t = v.reverse().map(g => g.ch);
  const out = [];
  for (let i = 0; i < t.length;) {
    if (/^[0-9\u0660-\u0669A-Za-z]/.test(t[i])) {
      let j = i; while (j < t.length && /^[0-9\u0660-\u0669A-Za-z./,:\u2013-]+$/.test(t[j])) j++;
      while (j > i + 1 && /^[./,:\u2013-]+$/.test(t[j - 1])) j--;
      out.push(...t.slice(i, j).reverse()); i = j;
    } else { out.push({ '(': ')', ')': '(', '[': ']', ']': '[', '«': '»', '»': '«' }[t[i]] || t[i]); i++; }
  }
  return out.join('').replace(/\u0640/g, '').replace(/[ \u00A0]+/g, ' ').trim();
}

async function pageLines(page, OPS) {
  const gs = (await glyphs(page, OPS)).filter(g => g.ch !== ' ' || true);
  gs.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const g of gs) {
    let L = lines.find(l => Math.abs(l.y - g.y) < Math.max(2, 0.35 * Math.min(l.size, g.size)) && g.size > 0.6 * l.size && g.size < 1.6 * l.size);
    if (!L) { L = { y: g.y, size: g.size, gs: [] }; lines.push(L); }
    L.gs.push(g); L.size = Math.max(L.size, g.size);
  }
  for (const L of lines) {
    L.gs.sort((a, b) => a.x - b.x);
    const ys = {}; for (const g of L.gs) if (g.ch !== ' ') { const k = Math.round(g.y); ys[k] = (ys[k] || 0) + 1; }
    const top = Object.entries(ys).sort((a, b) => b[1] - a[1])[0]; if (top) L.y = +top[0];
    // runs: split where the script changes between Syriac and Arabic or at a wide gap
    const runs = []; let cur = null;
    for (const g of L.gs) {
      if (g.ch === ' ') { if (cur && g.x - cur.x1 < 1.8 * L.size) cur.gs.push(g); continue; }
      const s = scriptOf(g.ch), main = s === 'syr' || s === 'ar' ? s : null;
      const gap = cur ? g.x - cur.x1 : 0;
      if (!cur || gap > 1.8 * L.size || (main && cur.script && main !== cur.script)) { cur = { x0: g.x, x1: g.x + g.w, script: main, gs: [] }; runs.push(cur); }
      if (main && !cur.script) cur.script = main;
      cur.gs.push(g); cur.x1 = Math.max(cur.x1, g.x + g.w);
    }
    for (const r of runs) { r.script = r.script || (r.gs.some(g => /[A-Za-z]/.test(g.ch)) ? 'lat' : 'neutral'); r.text = r.script === 'lat' ? r.gs.map(g => g.ch).join('') : rtlText(r.gs); r.cross = r.gs.some(g => g.ch === '\uFFFC'); }
    L.runs = runs.filter(r => r.gs.some(g => g.ch !== ' '));
    const ink = L.gs.filter(g => g.ch !== ' ');
    L.x0 = ink.length ? Math.min(...ink.map(g => g.x)) : L.gs[0].x; L.x1 = ink.length ? Math.max(...ink.map(g => g.x + g.w)) : L.gs[0].x;
    L.fonts = [...new Set(L.gs.map(g => g.font))];
  }
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

// grey boxes (instructions) and thin rules (footnote separators) from the drawing operators
async function shapes(page, OPS) {
  const ol = await page.getOperatorList(), out = []; let fill = null, ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    if (fn === OPS.restore) ctm = stack.pop() || ctm;
    if (fn === OPS.transform) ctm = mul(a, ctm);
    if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject || fn === OPS.paintInlineImageXObject) {
      const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]], ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
      out.push({ img: true, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
    }
    if (fn === OPS.setFillRGBColor) fill = a;
    if (fn === OPS.constructPath) {
      const box = a[2] || a[1]; // minMax
      const next = ol.fnArray[i + 1];
      if ((next === OPS.fill || next === OPS.eoFill) && box && box.length === 4) out.push({ x0: box[0], y0: box[1], x1: box[2], y1: box[3], fill: Array.isArray(fill) ? fill : (typeof fill === 'string' ? fill : null) });
    }
  }
  return out;
}

window.BookletPDF = { glyphs, pageLines, shapes, rtlText };
})();

/*
 * Western Syriac Transliteration — JavaScript port of syriac_transliterate.py
 * Converts pointed Syriac text to Latin transliteration (Western reading tradition).
 *
 * Keep this file in sync with syriac_transliterate.py.
 * Run `node test/parity.js` to check that both produce identical output.
 *
 * Works in the browser (window.SyriacTransliterate) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ── DIACRITIC CONSTANTS ─────────────────────────────────────────────────────
  const SILENT_MARKS = new Set(['̄', '̅', '̱']); // U+0331 = Linea Occultans
  const RUKKAKHA = '̈'; // soft-consonant / Syame (plural dots) — same codepoint
  const QUSHAYA = '̇';
  const DOT_BELOW = '̣';
  const TATWEEL = 'ـ';

  const ZQAPHA = 'ܳ';
  const ESASA = 'ܽ';
  const HBASA_MARKS = new Set(['ܺ', 'ܻ', 'ܿ']);
  const PTHAHA_MARKS = new Set(['ܰ', 'ܱ', 'ܲ']);

  const VOWEL_MAP = {
    'ܰ': 'a', 'ܱ': 'a', 'ܲ': 'a',
    'ܳ': 'o', 'ܴ': 'o', 'ܵ': 'o',
    'ܶ': 'e', 'ܷ': 'e', 'ܸ': 'e', 'ܹ': 'e',
    'ܺ': 'i', 'ܻ': 'i',
    'ܼ': 'u', 'ܽ': 'u', 'ܾ': 'u',
    'ܿ': 'i',
  };

  const U_VOWELS = new Set(['ܼ', 'ܽ', 'ܾ']);
  const IE_VOWELS = new Set(['ܺ', 'ܻ', 'ܿ', 'ܶ', 'ܷ', 'ܸ', 'ܹ',
    'ܳ', 'ܴ', 'ܵ']);

  const ALL_DIACRITICS = new Set([
    ...Object.keys(VOWEL_MAP), ...SILENT_MARKS,
    RUKKAKHA, QUSHAYA, DOT_BELOW, TATWEEL,
    '݀', '݁', '݂', '݃', '݄',
    '݅', '݆', '݇', '݈', '݉', '݊',
  ]);

  // ── CONSONANT MAPS ──────────────────────────────────────────────────────────
  const CONSONANT_HARD = {
    'ܐ': '', // Alaph — vowel carrier
    'ܒ': 'b', 'ܓ': 'g', 'ܔ': 'g',
    'ܕ': 'd', 'ܖ': 'd',
    'ܗ': 'h', 'ܘ': 'w', 'ܙ': 'z',
    'ܚ': 'ḥ', 'ܛ': 'ṭ', 'ܜ': 'ṭ',
    'ܝ': 'y', 'ܞ': 'y',
    'ܟ': 'k', 'ܠ': 'l', 'ܡ': 'm',
    'ܢ': 'n', 'ܣ': 's', 'ܤ': 's',
    'ܥ': "'", // Ain
    'ܦ': 'f', 'ܧ': 'p', 'ܨ': 'ṣ',
    'ܩ': 'q', 'ܪ': 'r', 'ܫ': 'š',
    'ܬ': 't',
    'ܭ': 'b', 'ܮ': 'g', 'ܯ': 'ḏ',
  };
  const CONSONANT_SOFT = {
    'ܒ': 'v', 'ܓ': 'ġ', 'ܕ': 'ḏ',
    'ܟ': 'ḵ', 'ܦ': 'f', 'ܬ': 'th',
  };

  const ALAPH = 'ܐ';
  const DALATH = 'ܕ';
  const WAW = 'ܘ';
  const YODH = 'ܝ';
  const AIN = 'ܥ';
  const TAW = 'ܬ';

  const TAW_SPIRANT_TRIGGERS = new Set([ALAPH, YODH, WAW]);

  const ALWAYS_CAPITALISE = ['kohno', "'amo", 'mšamšono'];

  const WORD_BOUNDARIES = new Set([' ', '\n', '\t', '\r', '.', ',', ':', ';', '!', '?', '(', ')', ']', '[']);
  const WHITESPACE = new Set([' ', '\n', '\t', '\r']);

  // ── HELPERS ─────────────────────────────────────────────────────────────────
  const cp = (ch) => ch.codePointAt(0);
  const isSyriacBase = (ch) => cp(ch) >= 0x0710 && cp(ch) <= 0x072F;
  const isSyriacDiacritic = (ch) => ALL_DIACRITICS.has(ch);
  const isWordBoundary = (ch) => WORD_BOUNDARIES.has(ch);
  function getVowelMark(diacs) {
    for (const d of diacs) if (d in VOWEL_MAP) return d;
    return null;
  }
  function isArabic(ch) {
    const c = cp(ch);
    return (c >= 0x0600 && c <= 0x06FF) || (c >= 0x0750 && c <= 0x077F) ||
      (c >= 0xFB50 && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFF);
  }
  const without = (set, remove) => new Set([...set].filter((x) => !remove.includes(x)));
  const intersects = (a, b) => [...a].some((x) => b.has(x));

  // ── TOKENISER ───────────────────────────────────────────────────────────────
  // Tokens: {type:'arabic', text} | {type:'other', ch} | {type:'syriac', base, diacs}
  function tokenise(text) {
    const chars = Array.from(text); // iterate by code point, like Python
    const tokens = [];
    let arabicBuf = [];
    let i = 0;

    const flushArabic = () => {
      if (arabicBuf.length) {
        tokens.push({ type: 'arabic', text: arabicBuf.join('') });
        arabicBuf = [];
      }
    };

    while (i < chars.length) {
      const ch = chars[i];
      if (isArabic(ch) && ch !== TATWEEL) {
        arabicBuf.push(ch); i++; continue;
      } else {
        flushArabic();
      }
      if (isSyriacBase(ch)) {
        const base = ch; i++; const diacs = [];
        while (i < chars.length && (isSyriacDiacritic(chars[i]) || chars[i] === TATWEEL)) {
          if (chars[i] !== TATWEEL) diacs.push(chars[i]);
          i++;
        }
        tokens.push({ type: 'syriac', base, diacs });
      } else if (isSyriacDiacritic(ch) || ch === TATWEEL) {
        i++;
      } else {
        tokens.push({ type: 'other', ch }); i++;
      }
    }
    flushArabic();
    return tokens;
  }

  // ── TRANSLITERATION ─────────────────────────────────────────────────────────
  function transliterateTokens(tokens) {
    const result = [];
    const n = tokens.length;

    function nextSyriacExists(idx) {
      for (let j = idx + 1; j < n; j++) {
        const t = tokens[j];
        if (t.type === 'syriac') return true;
        if (t.type === 'other' && isWordBoundary(t.ch)) return false;
      }
      return false;
    }

    function prevToken(idx) {
      for (let j = idx - 1; j >= 0; j--) {
        const t = tokens[j];
        if (t.type === 'syriac') return t;
        if (t.type === 'other' && isWordBoundary(t.ch)) return null;
      }
      return null;
    }

    function prevBase(idx) {
      const t = prevToken(idx);
      return t ? t.base : null;
    }

    // Like prevVowelMark but skips over a vowelless Alaph (silent carrier).
    function effectivePrevVowelMark(idx) {
      for (let j = idx - 1; j >= 0; j--) {
        const t = tokens[j];
        if (t.type === 'other') {
          if (isWordBoundary(t.ch)) return null;
          continue;
        }
        if (t.type === 'syriac') {
          const vm2 = getVowelMark(t.diacs);
          if (t.base === ALAPH && !vm2) continue; // vowelless Alaph is a silent carrier
          return vm2;
        }
      }
      return null;
    }

    function afterPunct(idx, chars) {
      for (let j = idx - 1; j >= 0; j--) {
        const t = tokens[j];
        if (t.type === 'other') {
          if (WHITESPACE.has(t.ch)) continue;
          return chars.has(t.ch);
        }
        return false;
      }
      return false;
    }

    function isWordInitial(idx) {
      for (let j = idx - 1; j >= 0; j--) {
        const t = tokens[j];
        if (t.type === 'syriac') return false;
        if (t.type === 'other' && isWordBoundary(t.ch)) return true;
      }
      return true;
    }

    // True if the IMMEDIATELY preceding Syriac letter is a word-initial Waw.
    function precededByWordInitialWaw(idx) {
      const pt = prevToken(idx);
      if (pt === null || pt.base !== WAW) return false;
      for (let j = idx - 1; j >= 0; j--) {
        if (tokens[j] === pt) return isWordInitial(j);
      }
      return false;
    }

    const CAP_PUNCT = new Set(['.', ':']);

    for (let idx = 0; idx < n; idx++) {
      const tok = tokens[idx];
      if (tok.type === 'arabic') { result.push(`[arabic: ${tok.text}]`); continue; }
      if (tok.type === 'other') { result.push(tok.ch); continue; }

      const { base, diacs: diacritics } = tok;
      const diacSet = new Set(diacritics);

      if (intersects(diacSet, SILENT_MARKS)) continue;

      const vowelMark = getVowelMark(diacritics);
      const vowel = vowelMark ? VOWEL_MAP[vowelMark] : '';

      const capitalise = idx === 0 || afterPunct(idx, CAP_PUNCT);
      const cap = (s) => {
        if (!capitalise || !s) return s;
        const first = Array.from(s)[0];
        return first.toUpperCase() + s.slice(first.length);
      };

      // ── WAW ──────────────────────────────────────────────────────────────
      if (base === WAW) {
        if (vowelMark === ESASA) { result.push(cap('u')); continue; }
        if (vowelMark === ZQAPHA) { result.push(cap('wo')); continue; }
        const epvm = effectivePrevVowelMark(idx);
        if (U_VOWELS.has(epvm)) continue; // silent u-mater
        if (epvm === ZQAPHA) continue;    // silent o-mater
        result.push(cap('w' + vowel)); continue;
      }

      // ── YODH ─────────────────────────────────────────────────────────────
      if (base === YODH) {
        const realDiacs = without(diacSet, [QUSHAYA, DOT_BELOW, RUKKAKHA]);
        if (intersects(realDiacs, HBASA_MARKS)) { result.push(cap('i')); continue; }
        if (realDiacs.size === 0) {
          const epvm = effectivePrevVowelMark(idx);
          if (PTHAHA_MARKS.has(epvm)) { result.push(cap('y')); continue; } // Pthaha before Yodh → y
          if (IE_VOWELS.has(epvm)) continue;                                // mater, silent
          result.push(!nextSyriacExists(idx) ? cap('y') : cap('i'));
          continue;
        }
        result.push(cap('y' + vowel)); continue;
      }

      // ── ALAPH ────────────────────────────────────────────────────────────
      if (base === ALAPH) {
        if (!vowelMark) {
          // Find the true preceding Syriac token, skipping non-boundary 'other'
          // tokens and bare Yodh / bare Waw that are silent matres lectionis.
          let truePrev = null;
          for (let j = idx - 1; j >= 0; j--) {
            const tj = tokens[j];
            if (tj.type === 'other') {
              if (isWordBoundary(tj.ch)) break;
              continue;
            }
            if (tj.type === 'syriac') {
              const real2 = without(new Set(tj.diacs), [QUSHAYA, DOT_BELOW, RUKKAKHA]);
              if (tj.base === YODH && real2.size === 0) continue;
              if (tj.base === WAW && real2.size === 0) continue;
              truePrev = tj;
              break;
            }
          }
          if (truePrev !== null && !getVowelMark(truePrev.diacs)) result.push(cap('a'));
          // else: prev has a vowel → Alaph is silent
        } else {
          result.push(cap(vowel));
        }
        continue;
      }

      // ── AIN ──────────────────────────────────────────────────────────────
      if (base === AIN) { result.push("'" + vowel); continue; }

      // ── DALATH: preceded by Yodh → always soft ḏ ─────────────────────────
      if (base === DALATH) {
        let cons;
        if (prevBase(idx) === YODH) cons = 'ḏ';
        else if (diacSet.has(RUKKAKHA) && !precededByWordInitialWaw(idx)) cons = CONSONANT_SOFT[base] ?? CONSONANT_HARD[base];
        else cons = CONSONANT_HARD[base];
        result.push(cap(cons + vowel)); continue;
      }

      // ── TAW ──────────────────────────────────────────────────────────────
      if (base === TAW) {
        const pb = prevBase(idx);
        const cons = (TAW_SPIRANT_TRIGGERS.has(pb) && !precededByWordInitialWaw(idx)) ? 'th' : 't';
        result.push(cap(cons + vowel)); continue;
      }

      // ── ALL OTHER CONSONANTS ─────────────────────────────────────────────
      let cons;
      if (diacSet.has(RUKKAKHA) && base in CONSONANT_SOFT && !precededByWordInitialWaw(idx)) {
        cons = CONSONANT_SOFT[base];
      } else {
        cons = base in CONSONANT_HARD ? CONSONANT_HARD[base]
          : `[U+${cp(base).toString(16).toUpperCase().padStart(4, '0')}]`;
      }
      result.push(cap(cons + vowel));
    }

    return result.join('');
  }

  // ── POST-PROCESSING ─────────────────────────────────────────────────────────
  // Python's \w / \b are Unicode-aware; JS \b is ASCII-only, so use lookarounds.
  const W = '[\\p{L}\\p{N}_]';
  const CAP_LETTER = /[a-zA-ZšḥṭṣḵḏġŠḤṬṢḴḎĠ]/u;
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Python str.strip() whitespace set (str.isspace()); note: excludes U+FEFF unlike JS \s.
  const PY_WS = '[\\t\\n\\v\\f\\r\\u001c-\\u001f \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
  const stripPy = (s) => s.replace(new RegExp(`^${PY_WS}+|${PY_WS}+$`, 'gu'), '');

  function postProcess(text) {
    const syriacPunct = { '܀': '.', '܁': ',', '܂': '.', '܃': ':', '܄': ';', '܅': '!', '܆': '?', '܇': '-', '܈': '–' };
    for (const [s, d] of Object.entries(syriacPunct)) text = text.split(s).join(d);
    const lines = text.split('\n').map((line) => stripPy(line.replace(/ {2,}/g, ' ')));
    text = stripPy(lines.join('\n'));
    text = text.replace(new RegExp(`otan(?!${W})`, 'giu'), 'othan');
    text = text.replace(new RegExp(`(?<!${W})btulto(?!${W})`, 'giu'), 'bthulto');
    for (const word of ALWAYS_CAPITALISE) {
      text = text.replace(new RegExp(escapeRe(word), 'giu'),
        (m) => m.replace(CAP_LETTER, (x) => x.toUpperCase()));
    }
    return text;
  }

  function transliterate(text) {
    return postProcess(transliterateTokens(tokenise(text)));
  }

  const api = { transliterate, tokenise, transliterateTokens, postProcess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SyriacTransliterate = api;
})(typeof window !== 'undefined' ? window : globalThis);

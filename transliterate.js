/*
 * Western Syriac Transliteration. Gives the same output as syriac_transliterate.py
 * (see test/parity.js). The earlier rules are kept in transliterate-v1.js for compare.html.
 *
 * Changes from the earlier rules (v1):
 *  1. Taw: its own marks decide first (qushaya → t, rukkakha → th). Unmarked
 *     Taw is th only right after a vowel sound (a vowel sign or a silent
 *     mater), not after consonantal y/w: ܒܰܝܬܳܐ bayto, ܡܰܘܬܳܐ mawto,
 *     ܒܶܝܬ݂ beth. After a silent Nun (assimilated, ܡܕܝܢ݇ܬܳܐ, ܐܰܢ̱ܬ) Taw is hard.
 *  2. ܦ with qushaya → p (ܦ݁ܰܘܠܳܘܣ Pawlos); otherwise f as before.
 *  3. Seyame: two dots above (U+0308) are always the plural dots, never
 *     rukkakha; only a dot below (U+0742, U+0323) is rukkakha. A ܓ ܕ ܟ ܦ ܬ under
 *     seyame is soft after a vowel; ܒ is not (Western usage). An unvowelled
 *     final ܐ in a seyame word reads -e (ܟܬ̈ܳܒ̈ܐ ktobe, ܡܰܠܟ̈ܶܐ malke).
 *  4. Syriac qushshaya U+0741 = qushaya, dot below U+0323 = rukkakha,
 *     U+0747 / U+0748 (talqana) = silent letter.
 *  5. Capital after ܂ ܀ and at a sentence-initial ܥ; Syriac punctuation is a
 *     word break; always-capitalised words match whole words only.
 *  6. Silent -ܗܝ in -awhy (ܐܺܝܬܰܘܗܝ ithaw) and silent Yodh in ܡܳܪܝ (Mor).
 *  7. Qushaya on ܕ after ܝ is respected (hard d).
 *  8. Yodh after zqapha is sounded: ܒܥܳܝ b'oy, ܪܰܒܳܐܝ raboy (but the adverb
 *     ending -ܳܐܝܬ is -oith).
 *  9. Final ܝ after a vowelless ܟ is silent (feminine "your"): ܐܰܒܽܘܟ݂ܝ abuḵ.
 * 10. Final ܗ̇ ("her") reads -eh when no vowel is written before it:
 *     ܨܠܳܬ݂ܗ̇ ṣlotheh, but ܕܰܟܪܺܝܗ̇ dakrih.
 * 11. h + h and b + b are split by a dash: šeloth-hun, wab-bo'utheḵ.
 * 12. Final ܝ after any vowelless consonant is silent in a vowelled word:
 *     ܐܶܬ݂ܡܳܠܝ ethmol.
 * 13. ܠܰܝܬ has a soft Taw like ܐܺܝܬ: ܠܰܝܬܰܘܗܝ laythaw.
 * 14. ܘ without a vowel is o between two consonants inside a word (ܨܠܘܬ݂ܶܟ݂ܝ
 *     ṣlotheḵ); w at the start or end of a word and next to a. With its own
 *     vowel it is always sounded: ܪܳܘܰܝܳܐ rowayo, ܕܰܢܩܰܘܽܘܢ danqawun.
 * 15. The Eastern u (U+073C) and o (U+073F) signs are vowels only on ܘ. On other
 *     letters they are a dot below (rukkakha) / above: ܕܰܚܢܳܢܳܟܼ daḥnonoḵ, ܠܳܗܿ loh.
 * 16. ܓ ܕ ܟ ܦ ܬ without a dot are soft after a vowel, as if rukkakha were
 *     written: ܐܰܟܡܳܐ aḵmo, ܠܳܟ loḵ, ܣܶܕܪܳܐ seḏro, ܦܰܓܪܳܐ faġro. ܒ is not.
 * 17. Some stems have a doubled letter that stays hard (HARD_STEMS):
 *     ܩܰܕܺܝܫܳܐ qadišo, ܚܰܟܺܝܡܳܐ ḥakimo, ܫܰܕܰܪ šadar.
 *
 * Works in the browser (window.SyriacTransliterate) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ── DIACRITIC CONSTANTS ─────────────────────────────────────────────────────
  const SILENT_MARKS = new Set(['̄', '̅', '̱', '݇', '݈']); // + U+0747/0748 talqana
  const RUKKAKHA = '̈'; // soft-consonant / Syame (plural dots) — same codepoint
  const SYRIAC_RUKKAKHA = '݂'; // ܟ݂ — read the same as RUKKAKHA
  const QUSHAYA = '̇';
  const SYRIAC_QUSHSHAYA = '݁'; // U+0741 — read the same as QUSHAYA
  const SEYAME = 'seyame'; // internal marker: U+0308 is always the plural dots
  const DOT_BELOW = '̣';
  const TATWEEL = 'ـ';

  const ZQAPHA = 'ܳ';
  const ESASA = 'ܽ';
  const RWAHA = '\u073F';        // Eastern o: a dot above ܘ
  const HBASA_ESASA = '\u073C';  // Eastern u: a dot below ܘ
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

  const O_VOWELS = new Set(['\u0733', '\u0734', '\u0735']);

  const ALL_DIACRITICS = new Set([
    ...Object.keys(VOWEL_MAP), ...SILENT_MARKS,
    RUKKAKHA, QUSHAYA, DOT_BELOW, TATWEEL,
    '݀', '݁', '݂', '݃', '݄',
    '݅', '݆', '݇', '݈', '݉', '݊',
  ]);

  // ── CONSONANT MAPS ──────────────────────────────────────────────────────────
  const CONSONANT_HARD = {
    'ܐ': '', // Alaph — vowel carrier
    'ܒ': 'b', 'ܓ': 'g', 'ܔ': 'ġ', // Gamal Garshuni ܔ = ġ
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

  const NUN = 'ܢ';
  const HE = 'ܗ';
  const KAPH = 'ܟ';
  const RESH = 'ܪ';
  const MIM = 'ܡ';
  const PE = 'ܦ';
  // Letters softened by the after-a-vowel rule. Western Syriac usually keeps ܒ
  // hard unless it is marked; an Eastern reading would add ܒ here.
  const SOFT_AFTER_VOWEL = new Set(['ܓ', 'ܕ', 'ܟ', 'ܦ', 'ܬ']);
  // 17. Words whose letter is doubled in speech, so it stays hard after a vowel:
  // [letters of the stem, position of the hard letter]. Matched anywhere in a word, so prefixes and endings are covered.
  const HARD_STEMS = [
    ['ܩܕܝܫ', 1], // qadišo, qadišto, qadiš
    ['ܚܟܝܡ', 1], // ḥakimo
    ['ܙܕܝܩ', 1], // zadiqe
    ['ܫܕܪ', 1],  // šadar (paʿʿel)
    ['ܥܕܪ', 1],  // ʿadar
    ['ܗܕܪ', 1],  // mhadar
    ['ܢܓܢ', 1],  // nagen
  ];
  const SYRIAC_PUNCT = ['܀', '܁', '܂', '܃', '܄', '܅', '܆', '܇', '܈', '܉', '܊', '܋', '܌', '܍'];

  const WORD_BOUNDARIES = new Set([' ', '\n', '\t', '\r', '.', ',', ':', ';', '!', '?', '(', ')', ']', '[', ...SYRIAC_PUNCT]);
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
          if (chars[i] !== TATWEEL) {
            const d = chars[i];
            // two dots above = seyame; only a dot below is rukkakha
            diacs.push(d === RUKKAKHA ? SEYAME : d === SYRIAC_RUKKAKHA || d === DOT_BELOW ? RUKKAKHA
              : d === SYRIAC_QUSHSHAYA ? QUSHAYA
              // Eastern u / o signs are vowels only on ܘ; elsewhere they are a plain dot below / above
              : d === HBASA_ESASA && base !== WAW ? RUKKAKHA
              : d === RWAHA && base !== WAW && base !== YODH ? QUSHAYA : d);
          }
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
  const bare = (t) => without(new Set(t.diacs), [QUSHAYA, DOT_BELOW, RUKKAKHA, SEYAME]).size === 0;
  const vm = (t) => (t ? getVowelMark(t.diacs) : null);

  // Word-level fixes before reading letter by letter: seyame and silent endings.
  function prepareWords(tokens) {
    let w = [];
    const flush = () => {
      if (w.length) {
        // 3. seyame (plural dots) never softens a letter by itself. A begadkepat
        // letter under it with no mark of its own is soft after a vowel.
        const seyame = w.filter((t) => t.diacs.includes(SEYAME));
        for (const t of seyame) {
          const i = w.indexOf(t);
          if (SOFT_AFTER_VOWEL.has(t.base) && i > 0 && vm(w[i - 1]) &&
            !t.diacs.includes(RUKKAKHA) && !t.diacs.includes(QUSHAYA)) t.diacs.push(RUKKAKHA);
        }
        // unvowelled plural ending ܐ: read it -e, as if the zlama were written (ܟܬܒ̈ܐ = ܟܬܒ̈ܶܐ)
        if (seyame.length && w.length >= 2) {
          const p1 = w[w.length - 2];
          if (w[w.length - 1].base === ALAPH && bare(w[w.length - 1]) && !vm(p1)) p1.diacs.push('\u0736');
        }
        const L = w.length;
        const silence = (t) => t.diacs.push('̱');
        // 6a. -awhy: ܥܰܒ݂ܕ̈ܰܘܗܝ, ܐܺܝܬܰܘܗܝ → He and Yodh are silent
        if (L >= 4 && w[L - 1].base === YODH && bare(w[L - 1]) && w[L - 2].base === HE && bare(w[L - 2]) &&
          w[L - 3].base === WAW && bare(w[L - 3]) && PTHAHA_MARKS.has(vm(w[L - 4]))) {
          silence(w[L - 1]); silence(w[L - 2]);
        }
        // 6b. ܡܳܪܝ (also with a one-letter prefix ܕ ܠ ܘ ܒ) → Mor
        if ((L === 3 || (L === 4 && 'ܕܠܘܒ'.includes(w[0].base))) &&
          w[L - 1].base === YODH && bare(w[L - 1]) && w[L - 2].base === RESH && !vm(w[L - 2]) &&
          w[L - 3].base === MIM && vm(w[L - 3]) === ZQAPHA) {
          silence(w[L - 1]);
        }
        // 9. feminine "your" -ܟܝ → the Yodh is silent
        if (L >= 3 && w[L - 1].base === YODH && bare(w[L - 1]) &&
          w[L - 2].base === KAPH && bare(w[L - 2])) silence(w[L - 1]);
        // 10. "her" -ܗ̇ → -eh, unless a vowel (or its mater) is already written before it
        if (L >= 2 && w[L - 1].base === HE && w[L - 1].diacs.includes(QUSHAYA) && !vm(w[L - 1]) &&
          bare(w[L - 2]) && ![ALAPH, WAW, YODH].includes(w[L - 2].base)) w[L - 2].diacs.push('\u0736');
        // 12. in a vowelled word, final ܝ after a vowelless consonant is silent: ܐܶܬ݂ܡܳܠܝ (not ܒܢ̈ܝ)
        if (L >= 3 && !seyame.length && w.some(vm) && w[L - 1].base === YODH && bare(w[L - 1]) &&
          bare(w[L - 2]) && ![ALAPH, WAW, YODH].includes(w[L - 2].base)) silence(w[L - 1]);
        // 17. stems with a doubled letter: mark it hard
        const bases = w.map((t) => t.base).join('');
        for (const [stem, pos] of HARD_STEMS) {
          for (let i = bases.indexOf(stem); i >= 0; i = bases.indexOf(stem, i + 1)) {
            const t = w[i + pos];
            if (!t.diacs.includes(RUKKAKHA) && !t.diacs.includes(QUSHAYA)) t.diacs.push(QUSHAYA);
          }
        }
        // 13. ܠܰܝܬ is ܠܳܐ + ܐܺܝܬ, so its Taw is soft although it follows ay
        for (let i = 0; i + 2 < L && i <= 2; i++) {
          if (w[i].base === 'ܠ' && PTHAHA_MARKS.has(vm(w[i])) && w[i + 1].base === YODH && bare(w[i + 1]) &&
            w[i + 2].base === TAW && !w[i + 2].diacs.includes(QUSHAYA) &&
            (i + 3 === L || PTHAHA_MARKS.has(vm(w[i + 2])))) { w[i + 2].diacs.push(RUKKAKHA); break; }
        }
      }
      w = [];
    };
    for (const t of tokens) {
      if (t.type === 'syriac') w.push(t);
      else if (t.type === 'arabic' || isWordBoundary(t.ch)) flush();
    }
    flush();
  }

  function transliterateTokens(tokens) {
    prepareWords(tokens);
    const result = [];
    const n = tokens.length;
    let wordOut = ''; // Latin produced so far for the current word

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

    // Is the next sounded letter of the word a consonant (not ܐ, ܘ or a vowel-like ܝ)?
    function consonantFollows(idx) {
      for (let j = idx + 1; j < n; j++) {
        const t = tokens[j];
        if (t.type !== 'syriac') { if (t.type === 'arabic' || isWordBoundary(t.ch)) return false; continue; }
        if (intersects(new Set(t.diacs), SILENT_MARKS)) continue;
        return !(t.base === ALAPH || t.base === WAW || (t.base === YODH && !vm(t)));
      }
      return false;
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

    const CAP_PUNCT = new Set(['.', ':', '܀', '܂', '܃']);
    const NOT_VOWELS = [QUSHAYA, DOT_BELOW, RUKKAKHA, SEYAME];

    function step(idx) {
      const tok = tokens[idx];
      if (tok.type === 'arabic') { result.push(`[arabic: ${tok.text}]`); return; }
      if (tok.type === 'other') { result.push(tok.ch); return; }

      const { base, diacs: diacritics } = tok;
      const diacSet = new Set(diacritics);

      if (intersects(diacSet, SILENT_MARKS)) return;

      const vowelMark = getVowelMark(diacritics);
      const vowel = vowelMark ? VOWEL_MAP[vowelMark] : '';

      const capitalise = capNext; // first sounded letter of the text or a sentence
      const cap = (s) => {
        if (!capitalise || !s) return s;
        // A word-initial Ain counts as the first letter: its ' takes the capital, so 'al stays lower case
        return s[0].toUpperCase() + s.slice(1);
      };

      // ── WAW ──────────────────────────────────────────────────────────────
      if (base === WAW) {
        if (U_VOWELS.has(vowelMark)) {
          if (U_VOWELS.has(vm(prevToken(idx)))) return; // u written twice
          result.push(cap(/[aeiou]$/i.test(wordOut) ? 'wu' : 'u')); return; // ܕܰܢܩܰܘܽܘܢ danqawun
        }
        if (vowelMark === RWAHA) { result.push(cap(/[aeiou]$/i.test(wordOut) ? 'wo' : 'o')); return; }
        if (!vowelMark) {
          const epvm = effectivePrevVowelMark(idx);
          if (U_VOWELS.has(epvm)) return; // silent u-mater
          if (epvm === ZQAPHA) return;    // silent o-mater
          if (wordOut && !/[aeiouw]$/i.test(wordOut) && consonantFollows(idx)) { result.push(cap('o')); return; }
        }
        result.push(cap('w' + vowel)); return;
      }

      // ── YODH ─────────────────────────────────────────────────────────────
      if (base === YODH) {
        const realDiacs = without(diacSet, NOT_VOWELS);
        if (intersects(realDiacs, HBASA_MARKS)) { result.push(cap('i')); return; }
        if (realDiacs.size === 0) {
          const epvm = effectivePrevVowelMark(idx);
          if (PTHAHA_MARKS.has(epvm)) { result.push(cap('y')); return; } // Pthaha before Yodh → y
          if (O_VOWELS.has(epvm)) {                                       // never a mater after o
            const adverb = prevBase(idx) === ALAPH && nextSyriacExists(idx); // -ܳܐܝܬ → -oith
            result.push(cap(adverb ? 'i' : 'y')); return;
          }
          if (IE_VOWELS.has(epvm)) return;                                // mater, silent
          result.push(!nextSyriacExists(idx) ? cap('y') : cap('i'));
          return;
        }
        result.push(cap('y' + vowel)); return;
      }

      // ── ALAPH ────────────────────────────────────────────────────────────
      if (base === ALAPH) {
        if (!vowelMark) {
          let truePrev = null;
          for (let j = idx - 1; j >= 0; j--) {
            const tj = tokens[j];
            if (tj.type === 'other') {
              if (isWordBoundary(tj.ch)) break;
              continue;
            }
            if (tj.type === 'syriac') {
              const real2 = without(new Set(tj.diacs), NOT_VOWELS);
              if (tj.base === YODH && real2.size === 0) continue;
              if (tj.base === WAW && real2.size === 0) continue;
              truePrev = tj;
              break;
            }
          }
          const nxt = tokens[idx + 1];
          const yodhVowel = !!nxt && nxt.type === 'syriac' && nxt.base === YODH &&
            without(new Set(nxt.diacs), NOT_VOWELS).size === 0;
          if (truePrev === null) { if (!yodhVowel) result.push(cap('a')); }
          else if (!getVowelMark(truePrev.diacs)) result.push(cap('a'));
        } else {
          result.push(cap(vowel));
        }
        return;
      }

      // ── AIN ──────────────────────────────────────────────────────────────
      if (base === AIN) { result.push(cap("'" + vowel)); return; }

      // 16. ܓ ܕ ܟ ܦ ܬ without a dot are soft after a vowel (ܒ is not: Western usage)
      const soft = (diacSet.has(RUKKAKHA) || (!diacSet.has(QUSHAYA) && SOFT_AFTER_VOWEL.has(base) && /[aeiou]$/i.test(wordOut))) &&
        !precededByWordInitialWaw(idx);
      const hard = diacSet.has(QUSHAYA);

      // ── DALATH: preceded by Yodh → soft ḏ, unless marked hard ────────────
      if (base === DALATH) {
        let cons;
        if (hard) cons = 'd';
        else if (prevBase(idx) === YODH || soft) cons = 'ḏ';
        else cons = 'd';
        result.push(cap(cons + vowel)); return;
      }

      // ── TAW ──────────────────────────────────────────────────────────────
      if (base === TAW) {
        const pt = prevToken(idx);
        let cons;
        if (pt && pt.base === NUN && intersects(new Set(pt.diacs), SILENT_MARKS)) cons = 't'; // assimilated n: ܡܕܝܢ݇ܬܳܐ
        else if (hard) cons = 't';
        else if (diacSet.has(RUKKAKHA)) cons = soft ? 'th' : 't';
        else cons = /[aeiou]$/i.test(wordOut) ? 'th' : 't'; // after a vowel sound
        result.push(cap(cons + vowel)); return;
      }

      // ── PE: qushaya → p ──────────────────────────────────────────────────
      if (base === PE && hard) { result.push(cap('p' + vowel)); return; }

      // ── ALL OTHER CONSONANTS ─────────────────────────────────────────────
      let cons;
      if (soft && base in CONSONANT_SOFT) {
        cons = CONSONANT_SOFT[base];
      } else {
        cons = base in CONSONANT_HARD ? CONSONANT_HARD[base]
          : `[U+${cp(base).toString(16).toUpperCase().padStart(4, '0')}]`;
      }
      result.push(cap(cons + vowel));
    }

    let capNext = true;
    for (let idx = 0; idx < n; idx++) {
      const before = result.length;
      step(idx);
      const tok = tokens[idx];
      // h + h, b + b: a dash keeps the two letters apart (šeloth-hun, wab-bo'utheḵ)
      if (tok.type === 'syriac' && wordOut && result.length > before) {
        const pair = (result[before - 1].slice(-1) + result[before][0]).toLowerCase();
        if (pair === 'hh' || pair === 'bb') result[before] = '-' + result[before];
      }
      const out = result.slice(before).join('');
      if (tok.type === 'syriac') { wordOut += out; if (out) capNext = false; }
      else {
        if (tok.type === 'arabic' || isWordBoundary(tok.ch)) wordOut = '';
        if (tok.type === 'arabic') capNext = false;
        else if (CAP_PUNCT.has(tok.ch)) capNext = true;
        else if (!WHITESPACE.has(tok.ch)) capNext = false;
      }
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
    text = text.replace(/([.,:;!?])(?=[\p{L}'])/gu, '$1 '); // ܀ܐ → ". A"
    const lines = text.split('\n').map((line) => stripPy(line.replace(/ {2,}/g, ' ')));
    text = stripPy(lines.join('\n'));
    text = text.replace(new RegExp(`(?<!${W})btulto(?!${W})`, 'giu'), (m) => m[0] + 'th' + m.slice(2)); // keep the capital
    for (const word of ALWAYS_CAPITALISE) {
      text = text.replace(new RegExp(`(?<!${W})${escapeRe(word)}(?!${W})`, 'giu'),
        (m) => m.replace(CAP_LETTER, (x) => x.toUpperCase()));
    }
    return text;
  }

  function transliterate(text) {
    return postProcess(transliterateTokens(tokenise(text)));
  }

  // ── LATIN → SYRIAC (reverse) ────────────────────────────────────────────────
  // Produces pointed Western Syriac that transliterates back to the same Latin
  // (see test/roundtrip.js). The Latin spelling does not record everything the
  // Syriac spelling does (silent letters, e.g. the Alaph in ܡܠܰܟ݂ܐ, or which
  // vowel sign variant was used), so the result is a phonetic spelling. The
  // conventions follow the forward rules above:
  //   word-initial vowel → Alaph carrier          a → ܐܰ
  //   i / u              → Hbasa + Yodh / Esasa + Waw (matres lectionis)
  //   word-final o       → Zqapha + silent Alaph   šlomo → ܫܠܳܡܳܐ
  //   ḏ                  → letter + rukkakha (U+0308)
  //   v                  → ܒ݂ (Beth + Syriac rukkakha U+0742)
  //   ġ                  → ܔ (Gamal Garshuni)
  //   ḵ                  → ܟ݂ (Kaph + Syriac rukkakha U+0742)
  const L2S_CONS = {
    b: 'ܒ', v: 'ܒ݂', g: 'ܓ', 'ġ': 'ܔ',
    d: 'ܕ', 'ḏ': 'ܕ݂', h: 'ܗ', w: 'ܘ', z: 'ܙ',
    'ḥ': 'ܚ', 'ṭ': 'ܛ', y: 'ܝ',
    k: 'ܟ', 'ḵ': 'ܟ݂', l: 'ܠ', m: 'ܡ', n: 'ܢ',
    s: 'ܣ', "'": 'ܥ', 'ʿ': 'ܥ', '’': 'ܥ',
    f: 'ܦ', p: 'ܦ݁', 'ṣ': 'ܨ', q: 'ܩ', r: 'ܪ',
    'š': 'ܫ', t: 'ܬ', th: 'ܬ݂',
  };
  const L2S_VOWEL = { a: 'ܰ', o: 'ܳ', e: 'ܶ', i: 'ܺ', u: 'ܽ' };
  const L2S_MATER = { i: YODH, u: WAW };
  const LATIN_WORD = /[a-zġḏḥṭḵṣš'ʿ’]+/g;

  function latinWordToSyriac(word) {
    // Split into units: {c: consonant} or {v: vowel}
    const units = [];
    for (let i = 0; i < word.length; i++) {
      const ch = word[i];
      if (ch === 't' && word[i + 1] === 'h') { units.push({ c: 'th' }); i++; continue; }
      if (ch in L2S_VOWEL) units.push({ v: ch });
      else if (ch in L2S_CONS) units.push({ c: ch });
      else units.push({ raw: ch });
    }
    // Apostrophe(s) with no letters around them are just punctuation.
    if (units.every((u) => u.c && L2S_CONS[u.c] === AIN && u.c !== 'th')) return word;

    let out = '';
    const vowelSign = (v, isLast) =>
      L2S_VOWEL[v] + (L2S_MATER[v] || '') + (v === 'o' && isLast ? ALAPH : '');
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const next = units[i + 1];
      if (u.raw) { out += u.raw; continue; }
      if (u.c) {
        // "wu": a Waw carrying Esasa reads as plain "u", so write consonantal
        // Waw first, then Waw + Esasa for the vowel.
        if (u.c === 'w' && next && next.v === 'u') { out += WAW + WAW + ESASA; i++; continue; }
        // unmarked ܓ ܕ ܟ ܬ after a vowel read soft, so a hard one there needs qushaya
        out += ('tdgk'.includes(u.c) && i > 0 && units[i - 1].v) ? L2S_CONS[u.c] + QUSHAYA : L2S_CONS[u.c];
        if (next && next.v) { out += vowelSign(next.v, i + 1 === units.length - 1); i++; }
        continue;
      }
      // Vowel without a consonant before it → carried by Alaph
      out += ALAPH + vowelSign(u.v, i === units.length - 1);
    }
    return out;
  }

  function latinToSyriac(text) {
    return text.normalize('NFC').toLowerCase()
      .replace(/h-(?=h)|b-(?=b)/g, (m) => m[0]) // the dash is only a reading aid
      .replace(LATIN_WORD, latinWordToSyriac);
  }

  const api = { transliterate, latinToSyriac, tokenise, transliterateTokens, postProcess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SyriacTransliterate = api;
})(typeof window !== 'undefined' ? window : globalThis);

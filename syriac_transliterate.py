#!/usr/bin/env python3
"""
Western Syriac Transliteration Script
Converts pointed Syriac text to Latin transliteration (Western reading tradition).

Usage:
    python syriac_transliterate.py <input.txt>
    python syriac_transliterate.py <input.txt> <output.txt>

Gives the same output as transliterate.js (see test/parity.js).

Changes from the earlier rules (v1):
 1. Taw: its own marks decide first (qushaya → t, rukkakha → th). Unmarked
    Taw is th only right after a vowel sound (a vowel sign or a silent
    mater), not after consonantal y/w: ܒܰܝܬܳܐ bayto, ܡܰܘܬܳܐ mawto,
    ܒܶܝܬ݂ beth. After a silent Nun (assimilated, ܡܕܝܢ݇ܬܳܐ, ܐܰܢ̱ܬ) Taw is hard.
 2. ܦ with qushaya → p (ܦ݁ܰܘܠܳܘܣ Pawlos); otherwise f as before.
 3. Seyame: two dots above (U+0308) are always the plural dots, never
    rukkakha; only a dot below (U+0742, U+0323) is rukkakha. A ܓ ܕ ܟ ܦ ܬ under
    seyame is soft after a vowel; ܒ is not (Western usage). An unvowelled
    final ܐ in a seyame word reads -e (ܟܬ̈ܳܒ̈ܐ ktobe, ܡܰܠܟ̈ܶܐ malke).
 4. Syriac qushshaya U+0741 = qushaya, dot below U+0323 = rukkakha,
    U+0747 / U+0748 (talqana) = silent letter.
 5. Capital after ܂ ܀ and at a sentence-initial ܥ; Syriac punctuation is a
    word break; always-capitalised words match whole words only.
 6. Silent -ܗܝ in -awhy (ܐܺܝܬܰܘܗܝ ithaw) and silent Yodh in ܡܳܪܝ (Mor).
 7. Qushaya on ܕ after ܝ is respected (hard d).
 8. Yodh after zqapha is sounded: ܒܥܳܝ b'oy, ܪܰܒܳܐܝ raboy (but the adverb
    ending -ܳܐܝܬ is -oith).
 9. Final ܝ after a vowelless ܟ is silent (feminine "your"): ܐܰܒܽܘܟ݂ܝ abuḵ.
10. Final ܗ̇ ("her") reads -eh when no vowel is written before it:
    ܨܠܳܬ݂ܗ̇ ṣlotheh, but ܕܰܟܪܺܝܗ̇ dakrih.
11. h + h and b + b are split by a dash: šeloth-hun, wab-bo'utheḵ.
12. Final ܝ after any vowelless consonant is silent in a vowelled word:
    ܐܶܬ݂ܡܳܠܝ ethmol.
13. ܠܰܝܬ has a soft Taw like ܐܺܝܬ: ܠܰܝܬܰܘܗܝ laythaw.
14. ܘ without a vowel is o between two consonants inside a word (ܨܠܘܬ݂ܶܟ݂ܝ
    ṣlotheḵ); w at the start or end of a word and next to a. With its own
    vowel it is always sounded: ܪܳܘܰܝܳܐ rowayo, ܕܰܢܩܰܘܽܘܢ danqawun.
15. The Eastern u (U+073C) and o (U+073F) signs are vowels only on ܘ. On other
    letters they are a dot below (rukkakha) / above: ܕܰܚܢܳܢܳܟܼ daḥnonoḵ, ܠܳܗܿ loh.
16. ܓ ܕ ܟ ܦ ܬ without a dot are soft after a vowel, as if rukkakha were
    written: ܐܰܟܡܳܐ aḵmo, ܠܳܟ loḵ, ܣܶܕܪܳܐ seḏro, ܦܰܓܪܳܐ faġro. ܒ is not.
17. Some stems have a doubled letter that stays hard (HARD_STEMS):
    ܩܰܕܺܝܫܳܐ qadišo, ܚܰܟܺܝܡܳܐ ḥakimo, ܫܰܕܰܪ šadar.
"""

import sys, os, re, unicodedata

# ── DIACRITIC CONSTANTS ───────────────────────────────────────────────────────
SILENT_MARKS  = {'\u0304', '\u0305', '\u0331', '\u0747', '\u0748'}  # U+0331 = Linea Occultans, U+0747/0748 = talqana
RUKKAKHA      = '\u0308'   # internal marker for a soft consonant; a typed U+0308 becomes SEYAME
SYRIAC_RUKKAKHA = '\u0742' # Syriac rukkakha (e.g. ܟ݂) — read the same as RUKKAKHA
QUSHAYA       = '\u0307'
SYRIAC_QUSHSHAYA = '\u0741' # read the same as QUSHAYA
SEYAME        = 'seyame'   # internal marker: two dots above are always the plural dots
DOT_BELOW     = '\u0323'
TATWEEL       = '\u0640'

PTHAHA        = '\u0730'
ZQAPHA        = '\u0733'
ESASA         = '\u073D'
RWAHA         = '\u073F'   # Eastern o: a dot above ܘ
HBASA_ESASA   = '\u073C'   # Eastern u: a dot below ܘ
HBASA_MARKS   = {'\u073A', '\u073B', '\u073F'}
PTHAHA_MARKS  = {'\u0730', '\u0731', '\u0732'}

VOWEL_MAP = {
    '\u0730': 'a', '\u0731': 'a', '\u0732': 'a',
    '\u0733': 'o', '\u0734': 'o', '\u0735': 'o',
    '\u0736': 'e', '\u0737': 'e', '\u0738': 'e', '\u0739': 'e',
    '\u073A': 'i', '\u073B': 'i',
    '\u073C': 'u', '\u073D': 'u', '\u073E': 'u',
    '\u073F': 'i',
}

U_VOWELS  = {'\u073C', '\u073D', '\u073E'}
IE_VOWELS = {'\u073A', '\u073B', '\u073F', '\u0736', '\u0737', '\u0738', '\u0739',
             '\u0733', '\u0734', '\u0735'}

O_VOWELS  = {'\u0733', '\u0734', '\u0735'}

ALL_DIACRITICS = set(VOWEL_MAP.keys()) | SILENT_MARKS | {
    RUKKAKHA, QUSHAYA, DOT_BELOW, TATWEEL,
    '\u0740','\u0741','\u0742','\u0743','\u0744',
    '\u0745','\u0746','\u0747','\u0748','\u0749','\u074A',
}

# ── CONSONANT MAPS ────────────────────────────────────────────────────────────
CONSONANT_HARD = {
    '\u0710': '',    # Alaph — vowel carrier
    '\u0712': 'b',   '\u0713': 'g',   '\u0714': '\u0121',  # Gamal Garshuni ܔ = ġ
    '\u0715': 'd',   '\u0716': 'd',
    '\u0717': 'h',   '\u0718': 'w',   '\u0719': 'z',
    '\u071A': '\u1e25',  '\u071B': '\u1e6d',  '\u071C': '\u1e6d',
    '\u071D': 'y',   '\u071E': 'y',
    '\u071F': 'k',   '\u0720': 'l',   '\u0721': 'm',
    '\u0722': 'n',   '\u0723': 's',   '\u0724': 's',
    '\u0725': "'",   # Ain
    '\u0726': 'f',   '\u0727': 'p',   '\u0728': '\u1e63',
    '\u0729': 'q',   '\u072A': 'r',   '\u072B': '\u0161',
    '\u072C': 't',
    '\u072D': 'b',   '\u072E': 'g',   '\u072F': '\u1e0f',
}
CONSONANT_SOFT = {
    '\u0712': 'v',   '\u0713': '\u0121',   '\u0715': '\u1e0f',
    '\u071F': '\u1e35',  '\u0726': 'f',   '\u072C': 'th',
}

ALAPH  = '\u0710'
DALATH = '\u0715'
WAW    = '\u0718'
YODH   = '\u071D'
AIN    = '\u0725'
TAW    = '\u072C'
NUN    = '\u0722'
HE     = '\u0717'
KAPH   = '\u071F'
RESH   = '\u072A'
MIM    = '\u0721'
PE     = '\u0726'
LAMADH = '\u0720'

# Letters softened by the after-a-vowel rule. Western Syriac usually keeps ܒ hard
# unless it is marked; an Eastern reading would add ܒ here.
SOFT_AFTER_VOWEL = {'\u0713', DALATH, KAPH, PE, TAW}
# 17. Stems with a letter doubled in speech, which stays hard after a vowel:
# (letters of the stem, position of the hard letter); matched anywhere in a word.
HARD_STEMS = [
    ('\u0729\u0715\u071D\u072B', 1),  # ܩܕܝܫ qadišo, qadišto, qadiš
    ('\u071A\u071F\u071D\u0721', 1),  # ܚܟܝܡ ḥakimo
    ('\u0719\u0715\u071D\u0729', 1),  # ܙܕܝܩ zadiqe
    ('\u072B\u0715\u072A', 1),        # ܫܕܪ šadar (paʿʿel)
    ('\u0725\u0715\u072A', 1),        # ܥܕܪ ʿadar
    ('\u0717\u0715\u072A', 1),        # ܗܕܪ mhadar
    ('\u0722\u0713\u0722', 1),        # ܢܓܢ nagen
]
NOT_VOWELS = {QUSHAYA, DOT_BELOW, RUKKAKHA, SEYAME}
SYRIAC_PUNCT = {chr(c) for c in range(0x0700, 0x070E)}
CAP_PUNCT  = {'.', ':', '\u0700', '\u0702', '\u0703'}

ALWAYS_CAPITALISE = {'kohno', "'amo", 'mšamšono'}

# ── HELPERS ───────────────────────────────────────────────────────────────────
def is_syriac_base(ch):   return 0x0710 <= ord(ch) <= 0x072F
def is_syriac_diacritic(ch): return ch in ALL_DIACRITICS
def get_vowel_mark(diacs):
    for d in diacs:
        if d in VOWEL_MAP: return d
    return None
def is_word_boundary(ch):
    return ch in (' ','\n','\t','\r','.',',',':',';','!','?','(',')',']','[') or ch in SYRIAC_PUNCT
def ends_in_vowel(s): return s[-1:].lower() in ('a','e','i','o','u')
def is_arabic(ch):
    cp = ord(ch)
    return (0x0600<=cp<=0x06FF or 0x0750<=cp<=0x077F or
            0xFB50<=cp<=0xFDFF or 0xFE70<=cp<=0xFEFF)

def read_mark(d, base):
    """The mark as the rules below see it."""
    if d == RUKKAKHA: return SEYAME                        # two dots above = plural dots
    if d in (SYRIAC_RUKKAKHA, DOT_BELOW): return RUKKAKHA  # only a dot below is rukkakha
    if d == SYRIAC_QUSHSHAYA: return QUSHAYA
    # Eastern u / o signs are vowels only on ܘ; elsewhere a plain dot below / above
    if d == HBASA_ESASA and base != WAW: return RUKKAKHA
    if d == RWAHA and base not in (WAW, YODH): return QUSHAYA
    return d

# ── TOKENISER ─────────────────────────────────────────────────────────────────
def tokenise(text):
    tokens, arabic_buf = [], []
    i = 0

    def flush_arabic():
        if arabic_buf:
            tokens.append(('arabic', ''.join(arabic_buf)))
            arabic_buf.clear()

    while i < len(text):
        ch = text[i]
        if is_arabic(ch) and ch != TATWEEL:
            arabic_buf.append(ch); i += 1; continue
        else:
            flush_arabic()
        if is_syriac_base(ch):
            base = ch; i += 1; diacs = []
            while i < len(text) and (is_syriac_diacritic(text[i]) or text[i] == TATWEEL):
                if text[i] != TATWEEL:
                    diacs.append(read_mark(text[i], base))
                i += 1
            tokens.append(('syriac', base, diacs))
        elif is_syriac_diacritic(ch) or ch == TATWEEL:
            i += 1
        else:
            tokens.append(('other', ch)); i += 1

    flush_arabic()
    return tokens

# ── WORD-LEVEL FIXES ──────────────────────────────────────────────────────────
# Tokens are ('syriac', base, diacs); diacs is a list that is extended here.
def bare(t):
    """No vowel and no silent mark on this letter."""
    return not (set(t[2]) - NOT_VOWELS)

def vm(t):
    return get_vowel_mark(t[2]) if t else None

def prepare_word(w):
    """Plural dots and silent endings, before the word is read letter by letter."""
    L = len(w)
    if not L: return
    silence = lambda t: t[2].append('\u0331')
    # 3. Seyame never softens a letter by itself. A begadkepat letter under it
    # with no mark of its own is soft after a vowel.
    seyame = [i for i, t in enumerate(w) if SEYAME in t[2]]
    for i in seyame:
        t = w[i]
        if (t[1] in SOFT_AFTER_VOWEL and i > 0 and vm(w[i-1])
                and RUKKAKHA not in t[2] and QUSHAYA not in t[2]):
            t[2].append(RUKKAKHA)
    last  = w[-1]
    prev  = w[-2] if L >= 2 else None
    final_yodh = last[1] == YODH and bare(last)
    # unvowelled plural ending ܐ: read it -e, as if the zlama were written
    if seyame and L >= 2 and last[1] == ALAPH and bare(last) and not vm(prev):
        prev[2].append('\u0736')
    # 6a. -awhy: ܐܺܝܬܰܘܗܝ → He and Yodh are silent
    if (L >= 4 and final_yodh and prev[1] == HE and bare(prev)
            and w[-3][1] == WAW and bare(w[-3]) and vm(w[-4]) in PTHAHA_MARKS):
        silence(last); silence(prev)
    # 6b. ܡܳܪܝ (also with a one-letter prefix ܕ ܠ ܘ ܒ) → Mor
    if ((L == 3 or (L == 4 and w[0][1] in (DALATH, LAMADH, WAW, '\u0712')))
            and last[1] == YODH and bare(last) and prev[1] == RESH and not vm(prev)
            and w[-3][1] == MIM and vm(w[-3]) == ZQAPHA):
        silence(last)
    # 9. feminine "your" -ܟܝ → the Yodh is silent
    if L >= 3 and last[1] == YODH and bare(last) and prev[1] == KAPH and bare(prev):
        silence(last)
    # 10. "her" -ܗ̇ → -eh, unless a vowel (or its mater) is already written before it
    if (L >= 2 and last[1] == HE and QUSHAYA in last[2] and not vm(last)
            and bare(prev) and prev[1] not in (ALAPH, WAW, YODH)):
        prev[2].append('\u0736')
    # 12. in a vowelled word, final ܝ after a vowelless consonant is silent: ܐܶܬ݂ܡܳܠܝ (not ܒܢ̈ܝ)
    if (L >= 3 and not seyame and any(vm(t) for t in w) and last[1] == YODH and bare(last)
            and bare(prev) and prev[1] not in (ALAPH, WAW, YODH)):
        silence(last)
    # 17. stems with a doubled letter: mark it hard
    bases = ''.join(t[1] for t in w)
    for stem, pos in HARD_STEMS:
        i = bases.find(stem)
        while i >= 0:
            t = w[i + pos]
            if RUKKAKHA not in t[2] and QUSHAYA not in t[2]: t[2].append(QUSHAYA)
            i = bases.find(stem, i + 1)
    # 13. ܠܰܝܬ is ܠܳܐ + ܐܺܝܬ, so its Taw is soft although it follows ay
    for i in range(min(3, L - 2)):
        taw = w[i+2]
        if (w[i][1] == LAMADH and vm(w[i]) in PTHAHA_MARKS and w[i+1][1] == YODH and bare(w[i+1])
                and taw[1] == TAW and QUSHAYA not in taw[2]
                and (i + 3 == L or vm(taw) in PTHAHA_MARKS)):
            taw[2].append(RUKKAKHA); break

def prepare_words(tokens):
    w = []
    for t in tokens:
        if t[0] == 'syriac': w.append(t)
        elif t[0] == 'arabic' or is_word_boundary(t[1]):
            prepare_word(w); w = []
    prepare_word(w)

# ── TRANSLITERATION ───────────────────────────────────────────────────────────
def transliterate_tokens(tokens):
    return ''.join(f'[arabic: {t}]' if k == 'arabic' else t for k, t, _ in transliterate_pieces(tokens))

def transliterate_pieces(tokens):
    """The reading as pieces (kind, text, base): kind is 'letter' (the Latin of one
    Syriac letter, base is that letter), 'other' or 'arabic'. syriac_arabic.py
    writes the same pieces in Arabic letters."""
    prepare_words(tokens)
    n = len(tokens)

    def next_syriac_exists(idx):
        for j in range(idx+1, n):
            t = tokens[j]
            if t[0] == 'syriac': return True
            if t[0] == 'other' and is_word_boundary(t[1]): return False
        return False

    def prev_token(idx):
        for j in range(idx-1, -1, -1):
            t = tokens[j]
            if t[0] == 'syriac': return t
            if t[0] == 'other' and is_word_boundary(t[1]): return None
        return None

    def prev_base(idx):
        t = prev_token(idx)
        return t[1] if t else None

    def effective_prev_vowel_mark(idx):
        """Vowel mark of the previous letter, looking through a vowelless Alaph
        (silent carrier), as in ܒܽܐܘ."""
        for j in range(idx - 1, -1, -1):
            t = tokens[j]
            if t[0] == 'other':
                if is_word_boundary(t[1]): return None
                continue
            if t[0] == 'syriac':
                mark = vm(t)
                if t[1] == ALAPH and not mark: continue
                return mark
        return None

    def consonant_follows(idx):
        """Is the next sounded letter of the word a consonant (not ܐ, ܘ or a vowel-like ܝ)?"""
        for j in range(idx+1, n):
            t = tokens[j]
            if t[0] != 'syriac':
                if t[0] == 'arabic' or is_word_boundary(t[1]): return False
                continue
            if set(t[2]) & SILENT_MARKS: continue
            return not (t[1] in (ALAPH, WAW) or (t[1] == YODH and not vm(t)))
        return False

    def is_word_initial(idx):
        for j in range(idx-1, -1, -1):
            t = tokens[j]
            if t[0] == 'syriac': return False
            if t[0] == 'other' and is_word_boundary(t[1]): return True
        return True

    def preceded_by_word_initial_waw(idx):
        """True if the IMMEDIATELY preceding Syriac letter is a word-initial Waw."""
        pt = prev_token(idx)
        if pt is None or pt[1] != WAW: return False
        for j in range(idx-1, -1, -1):
            if tokens[j] is pt:
                return is_word_initial(j)
        return False

    def read_letter(idx, word_out):
        """Latin for one Syriac letter; word_out is the Latin of the word so far."""
        _, base, diacritics = tokens[idx]
        diac_set = set(diacritics)
        if diac_set & SILENT_MARKS: return ''

        vowel_mark = get_vowel_mark(diacritics)
        vowel = VOWEL_MAP[vowel_mark] if vowel_mark else ''

        # ── WAW ──────────────────────────────────────────────────────────────
        if base == WAW:
            if vowel_mark in U_VOWELS:
                if vm(prev_token(idx)) in U_VOWELS: return ''      # u written twice
                return 'wu' if ends_in_vowel(word_out) else 'u'    # ܕܰܢܩܰܘܽܘܢ danqawun
            if vowel_mark == RWAHA:
                return 'wo' if ends_in_vowel(word_out) else 'o'
            if not vowel_mark:
                epvm = effective_prev_vowel_mark(idx)
                if epvm in U_VOWELS or epvm == ZQAPHA: return ''   # silent u- or o-mater
                if (word_out and not ends_in_vowel(word_out) and word_out[-1].lower() != 'w'
                        and consonant_follows(idx)):
                    return 'o'                                     # between two consonants
            return 'w' + vowel

        # ── YODH ─────────────────────────────────────────────────────────────
        if base == YODH:
            real_diacs = diac_set - NOT_VOWELS
            if HBASA_MARKS & real_diacs: return 'i'
            if not real_diacs:
                epvm = effective_prev_vowel_mark(idx)
                if epvm in PTHAHA_MARKS: return 'y'                # Pthaha before Yodh → y
                if epvm in O_VOWELS:                               # sounded after o, but -ܳܐܝܬ → -oith
                    return 'i' if prev_base(idx) == ALAPH and next_syriac_exists(idx) else 'y'
                if epvm in IE_VOWELS: return ''                    # mater, silent
                return 'i' if next_syriac_exists(idx) else 'y'
            return 'y' + vowel

        # ── ALAPH ────────────────────────────────────────────────────────────
        if base == ALAPH:
            if vowel_mark: return vowel
            # Find the true preceding letter, skipping a bare Yodh or Waw
            true_prev = None
            for j in range(idx - 1, -1, -1):
                tj = tokens[j]
                if tj[0] == 'other':
                    if is_word_boundary(tj[1]): break
                    continue
                if tj[0] == 'syriac':
                    if tj[1] in (YODH, WAW) and bare(tj): continue
                    true_prev = tj
                    break
            if true_prev is None:
                # word-initial unpointed Alaph, also after a bare Waw prefix:
                # ܐܠܗܐ → alha, ܘܐܠܗܐ → walha (but ܐܝܬ → ith: Yodh gives the vowel)
                nxt = tokens[idx + 1] if idx + 1 < n else None
                yodh_vowel = (nxt is not None and nxt[0] == 'syriac'
                              and nxt[1] == YODH and bare(nxt))
                return '' if yodh_vowel else 'a'
            return '' if vm(true_prev) else 'a'

        # ── AIN ──────────────────────────────────────────────────────────────
        if base == AIN: return "'" + vowel

        hard = QUSHAYA in diac_set
        # 16. ܓ ܕ ܟ ܦ ܬ without a dot are soft after a vowel (ܒ is not: Western usage)
        soft = ((RUKKAKHA in diac_set or (not hard and base in SOFT_AFTER_VOWEL and ends_in_vowel(word_out)))
                and not preceded_by_word_initial_waw(idx))

        # ── DALATH: preceded by Yodh → soft ḏ, unless marked hard ────────────
        if base == DALATH:
            return ('\u1e0f' if not hard and (soft or prev_base(idx) == YODH) else 'd') + vowel

        # ── TAW ──────────────────────────────────────────────────────────────
        if base == TAW:
            pt = prev_token(idx)
            if pt and pt[1] == NUN and set(pt[2]) & SILENT_MARKS: th = False  # assimilated n
            elif hard: th = False
            elif RUKKAKHA in diac_set: th = soft
            else: th = ends_in_vowel(word_out)                     # after a vowel sound
            return ('th' if th else 't') + vowel

        # ── PE: qushaya → p ──────────────────────────────────────────────────
        if base == PE and hard: return 'p' + vowel

        # ── ALL OTHER CONSONANTS ─────────────────────────────────────────────
        if soft and base in CONSONANT_SOFT: return CONSONANT_SOFT[base] + vowel
        return CONSONANT_HARD.get(base, f'[U+{ord(base):04X}]') + vowel

    result   = []
    word_out = ''     # Latin produced so far for the current word
    cap_next = True   # next sounded letter starts the text or a sentence
    for idx, tok in enumerate(tokens):
        if tok[0] == 'arabic':
            result.append(('arabic', tok[1], None))
            word_out = ''; cap_next = False
        elif tok[0] == 'other':
            ch = tok[1]
            result.append(('other', ch, None))
            if is_word_boundary(ch): word_out = ''
            if ch in CAP_PUNCT: cap_next = True
            elif ch not in (' ', '\n', '\t', '\r'): cap_next = False
        else:
            out = read_letter(idx, word_out)
            if not out: continue
            # A word-initial Ain counts as the first letter: its ' takes the capital
            if cap_next: out = out[0].upper() + out[1:]
            # h + h, b + b: a dash keeps the two letters apart (šeloth-hun, wab-bo'utheḵ)
            if word_out and (result[-1][1][-1:] + out[0]).lower() in ('hh', 'bb'): out = '-' + out
            result.append(('letter', out, tok[1]))
            word_out += out; cap_next = False

    return result

# ── POST-PROCESSING ───────────────────────────────────────────────────────────
def post_process(text):
    syriac_punct = {'܀':'.','܁':',','܂':'.','܃':':','܄':';','܅':'!','܆':'?','܇':'-','܈':'–'}
    for s, d in syriac_punct.items():
        text = text.replace(s, d)
    # a space between punctuation and the next letter: ܀ܐ → ". A"
    def space_after(m):
        nxt = text[m.end():m.end()+1]
        return m.group(0) + (' ' if nxt == "'" or (nxt and unicodedata.category(nxt)[0] == 'L') else '')
    text = re.sub(r'[.,:;!?]', space_after, text)
    lines = [re.sub(r'  +', ' ', line).strip() for line in text.split('\n')]
    text = '\n'.join(lines).strip()
    text = re.sub(r'\bbtulto\b', lambda m: m.group(0)[0] + 'th' + m.group(0)[2:], text, flags=re.IGNORECASE)
    for word in ALWAYS_CAPITALISE:
        pattern = re.compile(r'(?<!\w)' + re.escape(word) + r'(?!\w)', re.IGNORECASE)
        def cap_first_letter(m):
            s = m.group(0)
            return re.sub(r'([a-zA-Z\u0161\u1e25\u1e6d\u1e63\u1e35\u1e0f\u0121\u0160\u1e24\u1e6c\u1e62\u1e34\u1e0e\u0120])', lambda x: x.group(1).upper(), s, count=1)
        text = pattern.sub(cap_first_letter, text)
    return text

def transliterate(text):
    return post_process(transliterate_tokens(tokenise(text)))

def main():
    if len(sys.argv) < 2:
        print("Usage: python syriac_transliterate.py <input.txt> [output.txt]")
        sys.exit(1)
    input_path  = sys.argv[1]
    output_path = sys.argv[2] if len(sys.argv) > 2 else None
    if not os.path.exists(input_path):
        print(f"Error: File '{input_path}' not found."); sys.exit(1)
    filename = os.path.basename(input_path)
    with open(input_path, 'r', encoding='utf-8') as f:
        syriac_text = f.read()
    transliterated = transliterate(syriac_text)
    header    = filename
    separator = '─' * len(filename)
    output    = f"{header}\n{separator}\n\n{transliterated}\n"
    if output_path:
        with open(output_path, 'w', encoding='utf-8') as f:
            f.write(output)
        print(f"Transliteration saved to: {output_path}\n")
    print(output)

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""
Western Syriac Transliteration Script
Converts pointed Syriac text to Latin transliteration (Western reading tradition).

Usage:
    python syriac_transliterate.py <input.txt>
    python syriac_transliterate.py <input.txt> <output.txt>
"""

import sys, os, re

# ── DIACRITIC CONSTANTS ───────────────────────────────────────────────────────
SILENT_MARKS  = {'\u0304', '\u0305', '\u0331'}  # U+0331 = Linea Occultans
RUKKAKHA      = '\u0308'   # soft-consonant / Syame (plural dots) — same codepoint
SYRIAC_RUKKAKHA = '\u0742' # Syriac rukkakha (e.g. ܟ݂) — read the same as RUKKAKHA
QUSHAYA       = '\u0307'
DOT_BELOW     = '\u0323'
TATWEEL       = '\u0640'

PTHAHA        = '\u0730'
ZQAPHA        = '\u0733'
ESASA         = '\u073D'
HSOSO         = '\u073C'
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

TAW_SPIRANT_TRIGGERS = {ALAPH, YODH, WAW}

ALWAYS_CAPITALISE = {'kohno', "'amo", 'mšamšono'}

# ── HELPERS ───────────────────────────────────────────────────────────────────
def is_syriac_base(ch):   return 0x0710 <= ord(ch) <= 0x072F
def is_syriac_diacritic(ch): return ch in ALL_DIACRITICS
def get_vowel_mark(diacs):
    for d in diacs:
        if d in VOWEL_MAP: return d
    return None
def is_word_boundary(ch):
    return ch in (' ','\n','\t','\r','.',',',':',';','!','?','(',')',']','[')
def is_arabic(ch):
    cp = ord(ch)
    return (0x0600<=cp<=0x06FF or 0x0750<=cp<=0x077F or
            0xFB50<=cp<=0xFDFF or 0xFE70<=cp<=0xFEFF)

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
                    diacs.append(RUKKAKHA if text[i] == SYRIAC_RUKKAKHA else text[i])
                i += 1
            tokens.append(('syriac', base, diacs))
        elif is_syriac_diacritic(ch) or ch == TATWEEL:
            i += 1
        else:
            tokens.append(('other', ch)); i += 1

    flush_arabic()
    return tokens

# ── TRANSLITERATION ───────────────────────────────────────────────────────────
def transliterate_tokens(tokens):
    result = []
    n = len(tokens)

    def next_syriac_exists(idx):
        for j in range(idx+1, n):
            t = tokens[j]
            if t[0] == 'syriac': return True
            if t[0] == 'other' and is_word_boundary(t[1]): return False
        return False

    def next_syriac_token(idx):
        for j in range(idx+1, n):
            t = tokens[j]
            if t[0] == 'syriac': return t
            if t[0] == 'other' and is_word_boundary(t[1]): return None
        return None

    def prev_token(idx):
        for j in range(idx-1, -1, -1):
            t = tokens[j]
            if t[0] == 'syriac': return t
            if t[0] == 'other' and is_word_boundary(t[1]): return None
        return None

    def prev_vowel_mark(idx):
        t = prev_token(idx)
        return get_vowel_mark(t[2]) if t else None

    def prev_base(idx):
        t = prev_token(idx)
        return t[1] if t else None

    def effective_prev_vowel_mark(idx):
        """Like prev_vowel_mark but skips over a vowelless Alaph (silent carrier).

        Fixes patterns like:
          ܒܽܐܘ  – Waw sees Alaph (no vowel), must look through to Esasa on Beth
          ܺܐܝ   – Yodh sees Alaph (no vowel), must look through to Hbasa on Beth
        Without this, both letters fall to incorrect default output.
        """
        for j in range(idx - 1, -1, -1):
            t = tokens[j]
            if t[0] == 'other':
                if is_word_boundary(t[1]): return None
                continue
            if t[0] == 'syriac':
                b2, d2 = t[1], t[2]
                vm2 = get_vowel_mark(d2)
                if b2 == ALAPH and not vm2:
                    continue  # vowelless Alaph is a silent carrier — skip it
                return vm2
        return None

    def after_punct(idx, chars):
        for j in range(idx-1, -1, -1):
            t = tokens[j]
            if t[0] == 'other':
                if t[1] in (' ','\n','\t','\r'): continue
                return t[1] in chars
            return False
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

    for idx, tok in enumerate(tokens):
        if tok[0] == 'arabic':
            result.append(f'[arabic: {tok[1]}]'); continue
        if tok[0] == 'other':
            result.append(tok[1]); continue

        _, base, diacritics = tok
        diac_set = set(diacritics)

        if diac_set & SILENT_MARKS: continue

        vowel_mark = get_vowel_mark(diacritics)
        vowel = VOWEL_MAP[vowel_mark] if vowel_mark else ''

        capitalise = (idx == 0) or after_punct(idx, {'.', ':'})
        def cap(s):
            return (s[0].upper() + s[1:]) if (capitalise and s) else s

        # ── WAW ──────────────────────────────────────────────────────────────
        if base == WAW:
            if vowel_mark == ESASA:
                result.append(cap('u')); continue
            if vowel_mark == ZQAPHA:
                result.append(cap('wo')); continue
            # Bare Waw is a silent mater lectionis after a u-class or o-class
            # vowel. We look through a vowelless Alaph carrier to find the
            # effective preceding vowel (fixes ܒܽܐܘ → 'bu', not 'buw').
            # Each consonant now always emits its own vowel mark directly, so
            # Waw must never re-emit it — output 'w' only when truly consonantal.
            epvm = effective_prev_vowel_mark(idx)
            if epvm in U_VOWELS:
                continue                      # silent u-mater: ܢܽܘ, ܥܽܘ, ܒܽܐܘ…
            if epvm == ZQAPHA:
                continue                      # silent o-mater: ܢܳܘ…
            result.append(cap('w' + vowel)); continue

        # ── YODH ─────────────────────────────────────────────────────────────
        if base == YODH:
            real_diacs = diac_set - {QUSHAYA, DOT_BELOW, RUKKAKHA}
            if HBASA_MARKS & real_diacs:
                result.append(cap('i')); continue
            if not real_diacs:
                # Use effective_prev_vowel_mark so that a silent vowelless
                # Alaph (ܺܐܝ pattern) does not mask the true preceding vowel
                # and produce a spurious second 'i'.
                epvm = effective_prev_vowel_mark(idx)
                if epvm in PTHAHA_MARKS:
                    result.append(cap('y')); continue   # Pthaha before Yodh → y
                if epvm in IE_VOWELS:
                    continue                             # mater, silent
                result.append(cap('y') if not next_syriac_exists(idx) else cap('i'))
                continue
            result.append(cap('y' + vowel)); continue

        # ── ALAPH ─────────────────────────────────────────────────────────────
        if base == ALAPH:
            if not vowel_mark:
                # Find the true preceding Syriac token, skipping:
                #  - non-boundary 'other' tokens
                #  - bare Yodh or bare Waw that are silent matres lectionis
                true_prev = None
                word_start = True   # no Syriac letter before it in this word
                for j in range(idx - 1, -1, -1):
                    tj = tokens[j]
                    if tj[0] == 'other':
                        if is_word_boundary(tj[1]): break
                        continue
                    if tj[0] == 'syriac':
                        word_start = False
                        b2, d2 = tj[1], tj[2]
                        real2 = set(d2) - {QUSHAYA, DOT_BELOW, RUKKAKHA}
                        if b2 == YODH and not real2:
                            continue  # silent mater, keep walking back
                        if b2 == WAW and not real2:
                            continue  # silent mater, keep walking back
                        true_prev = tj
                        break
                nxt = tokens[idx + 1] if idx + 1 < len(tokens) else None
                yodh_vowel = (nxt is not None and nxt[0] == 'syriac' and nxt[1] == YODH
                              and not (set(nxt[2]) - {QUSHAYA, DOT_BELOW, RUKKAKHA}))
                if word_start:
                    # word-initial unpointed Alaph: ܐܠܗܐ → alha (but ܐܝܬ → ith: Yodh gives the vowel)
                    if not yodh_vowel:
                        result.append(cap('a'))
                elif true_prev is not None and not get_vowel_mark(true_prev[2]):
                    result.append(cap('a'))
                # else: prev has a vowel → Alaph is silent
            else:
                result.append(cap(vowel))
            continue

        # ── AIN ───────────────────────────────────────────────────────────────
        if base == AIN:
            result.append("'" + vowel)
            continue

        # ── DALATH: preceded by Yodh → always soft ḏ ─────────────────────────
        if base == DALATH:
            pb = prev_base(idx)
            if pb == YODH:
                cons = '\u1e0f'
            elif RUKKAKHA in diac_set and not preceded_by_word_initial_waw(idx):
                cons = CONSONANT_SOFT.get(base, CONSONANT_HARD[base])
            else:
                cons = CONSONANT_HARD[base]
            result.append(cap(cons + vowel)); continue

        # ── TAW ───────────────────────────────────────────────────────────────
        if base == TAW:
            pb = prev_base(idx)
            if pb in TAW_SPIRANT_TRIGGERS and not preceded_by_word_initial_waw(idx):
                cons = 'th'
            else:
                cons = 't'
            result.append(cap(cons + vowel)); continue

        # ── ALL OTHER CONSONANTS ──────────────────────────────────────────────
        has_rukkakha = RUKKAKHA in diac_set
        if has_rukkakha and base in CONSONANT_SOFT and not preceded_by_word_initial_waw(idx):
            cons = CONSONANT_SOFT[base]
        else:
            cons = CONSONANT_HARD.get(base, f'[U+{ord(base):04X}]')

        result.append(cap(cons + vowel))

    return ''.join(result)

# ── POST-PROCESSING ───────────────────────────────────────────────────────────
def post_process(text):
    syriac_punct = {'܀':'.','܁':',','܂':'.','܃':':','܄':';','܅':'!','܆':'?','܇':'-','܈':'–'}
    for s, d in syriac_punct.items():
        text = text.replace(s, d)
    lines = [re.sub(r'  +', ' ', line).strip() for line in text.split('\n')]
    text = '\n'.join(lines).strip()
    text = re.sub(r'otan\b', 'othan', text, flags=re.IGNORECASE)
    text = re.sub(r'\bbtulto\b', 'bthulto', text, flags=re.IGNORECASE)
    for word in ALWAYS_CAPITALISE:
        pattern = re.compile(re.escape(word), re.IGNORECASE)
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
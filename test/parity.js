#!/usr/bin/env node
// Checks that transliterate.js produces exactly the same output as syriac_transliterate.py.
// Usage: node test/parity.js [count] [file.txt ...]
//   count   number of random fuzz strings (default 20000)
//   files   optional real Syriac .txt files to compare as well
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { transliterate } = require('../transliterate.js');

const root = path.join(__dirname, '..');
const count = parseInt(process.argv[2], 10) || 20000;
const files = process.argv.slice(3);

// Building blocks: all Syriac letters, all handled diacritics, punctuation, Arabic, whitespace.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const letters = range(0x0710, 0x072F);
const common = ['ܐ', 'ܒ', 'ܕ', 'ܘ', 'ܝ', 'ܥ', 'ܬ', 'ܟ', 'ܓ', 'ܦ', 'ܢ', 'ܡ', 'ܠ', 'ܫ'];
const vowels = range(0x0730, 0x073F);
const marks = ['̄', '̅', '̱', '̈', '̇', '̣', 'ـ', ...range(0x0740, 0x074A)];
const other = [' ', ' ', ' ', '  ', '\n', '\t', '\r\n', '.', ',', ':', ';', '!', '?', '(', ')', '[', ']',
  ...range(0x0700, 0x0709), 'ب', 'ﷲ', 'a', 'K', '-', ' ', '😀', '﻿'];
// Words that exercise the post-processing rules
const latinBits = [' otan ', 'btulto', 'BTULTO', 'kohno', "'amo", 'mšamšono', 'MŠAMŠONO'];

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

function randomString() {
  let s = '';
  const len = 1 + Math.floor(rnd() * 40);
  for (let i = 0; i < len; i++) {
    const r = rnd();
    if (r < 0.45) s += pick(rnd() < 0.6 ? common : letters);
    else if (r < 0.70) s += pick(vowels);
    else if (r < 0.82) s += pick(marks);
    else if (r < 0.98) s += pick(other);
    else s += pick(latinBits);
  }
  return s;
}

const cases = [];
for (let i = 0; i < count; i++) cases.push(randomString());
for (const f of files) cases.push(fs.readFileSync(f, 'utf8'));

const py = `
import sys, json, importlib.util
spec = importlib.util.spec_from_file_location('st', sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
cases = json.load(sys.stdin)
json.dump([m.transliterate(c) for c in cases], sys.stdout, ensure_ascii=True)
`;
const pyOut = JSON.parse(execFileSync('python3', ['-c', py, path.join(root, 'syriac_transliterate.py')], {
  input: JSON.stringify(cases), maxBuffer: 1 << 30,
}).toString());

let fails = 0;
cases.forEach((c, i) => {
  const js = transliterate(c);
  if (js !== pyOut[i]) {
    if (++fails <= 10) {
      console.log(`MISMATCH #${i}\n  input:  ${JSON.stringify(c)}\n  python: ${JSON.stringify(pyOut[i])}\n  js:     ${JSON.stringify(js)}`);
    }
  }
});
console.log(`${cases.length - fails}/${cases.length} identical` + (fails ? `, ${fails} mismatches` : ''));
process.exit(fails ? 1 : 0);

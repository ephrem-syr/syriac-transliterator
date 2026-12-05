#!/usr/bin/env node
// Checks Latin → Syriac → Latin gives back the original Latin (ignoring case).
// Only Latin that the forward rules can actually produce is tested: e.g. "bayto"
// can never be produced (t after y is always read "th"), so random words are first
// normalised to their producible form with transliterate(latinToSyriac(word)).
// Usage: node test/roundtrip.js [count] [-v]
const { transliterate, latinToSyriac } = require('../transliterate.js');

const known = [
  'šlomo', 'aloho', 'maryam', 'kohno', 'mšamšono', 'barnošo', 'baytho', 'lu', 'li', 'leḵy',
  "'amo", 'qadišo', 'ṭubo', 'šubḥo', 'ḥubo', 'malko', 'mšiḥo', 'qurbono', 'ruḥo', 'yešu',
  'abo', 'bro', 'emo', 'urḥo', 'kad', 'šlomo lek maryam. kohno', 'line one\nline two',
];

const consonants = ['b', 'v', 'g', 'ġ', 'd', 'ḏ', 'h', 'w', 'z', 'ḥ', 'ṭ', 'y', 'k', 'ḵ', 'l', 'm', 'n', 's', "'", 'f', 'ṣ', 'q', 'r', 'š', 't'];
const vowels = ['a', 'o', 'e', 'i', 'u'];
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
function randomWord() {
  let w = '';
  const syl = 1 + Math.floor(rnd() * 4);
  for (let i = 0; i < syl; i++) {
    if (i > 0 || rnd() < 0.85) w += pick(consonants);
    if (rnd() < 0.15) w += pick(consonants);
    w += pick(vowels);
    if (rnd() < 0.3) w += pick(consonants);
  }
  return transliterate(latinToSyriac(w)).toLowerCase();
}

const verbose = process.argv.includes('-v');
const count = parseInt(process.argv[2], 10) || 20000;
const roundTrip = (s) => transliterate(latinToSyriac(s)).toLowerCase();

let knownFails = 0;
for (const c of known) {
  if (roundTrip(c) !== c) { knownFails++; console.log(`KNOWN WORD FAILED: ${JSON.stringify(c)} → ${latinToSyriac(c)} → ${JSON.stringify(roundTrip(c))}`); }
}

let ok = 0;
const examples = [];
for (let i = 0; i < count; i++) {
  const w = randomWord();
  const back = roundTrip(w);
  if (back === w) ok++;
  else if ((verbose || examples.length < 10) && !examples.includes(`${w} → ${back}`)) examples.push(`${w} → ${back}`);
}
const rate = (100 * ok) / count;
console.log(`known words: ${known.length - knownFails}/${known.length}`);
console.log(`random words: ${ok}/${count} round-trip identical (${rate.toFixed(2)}%)`);
if (examples.length) console.log('misses (rare letter combinations):\n  ' + examples.join('\n  '));
process.exit(knownFails || rate < 99.5 ? 1 : 0);

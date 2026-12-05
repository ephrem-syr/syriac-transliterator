# Syriac Transliterator

Website that transliterates pointed Syriac text into Latin letters and back (Western reading tradition).
Paste text or drop a `.txt` file; everything runs in the browser.

Live: https://ephrem-syr.github.io/syriac-transliterator/

- `index.html` – the web page
- `transliterate.js` – JavaScript port of `syriac_transliterate.py` (used by the page)
- `syriac_transliterate.py` – original command-line script: `python syriac_transliterate.py input.txt [output.txt]`
- `test/parity.js` – checks the JS port matches the Python script: `node test/parity.js`
- `test/roundtrip.js` – checks Latin → Syriac → Latin gives back the same Latin: `node test/roundtrip.js`

Latin → Syriac produces a phonetic pointed spelling (word-initial vowels on Alaph, i/u written with Yodh/Waw, final -o written ܳܐ). Silent letters other than that final Alaph cannot be recovered from the Latin.

When you change the rules in the Python script, make the same change in `transliterate.js` and run the parity test.

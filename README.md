# Syriac Transliterator

Website that transliterates pointed Syriac text into Latin letters (Western reading tradition).
Paste text or drop a `.txt` file; everything runs in the browser.

- `index.html` – the web page
- `transliterate.js` – JavaScript port of `syriac_transliterate.py` (used by the page)
- `syriac_transliterate.py` – original command-line script: `python syriac_transliterate.py input.txt [output.txt]`
- `test/parity.js` – checks the JS port matches the Python script: `node test/parity.js`

When you change the rules in the Python script, make the same change in `transliterate.js` and run the parity test.

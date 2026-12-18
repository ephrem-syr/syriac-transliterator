# Syriac Transliterator

Website that transliterates pointed Syriac text into Latin letters and back (Western reading tradition).
Paste text or drop a `.txt` file; everything runs in the browser.

Live: https://ephrem-syr.github.io/syriac-transliterator/

- `index.html` – the web page
- `transliterate.js` – JavaScript port of `syriac_transliterate.py` (used by the page)
- `syriac_transliterate.py` – command-line script with the same rules: `python syriac_transliterate.py input.txt [output.txt]`
- `compare.html` – compares the old and new reading rules; `transliterate-v1.js` holds the old rules for it
- `read.html`, `read.js` – reads printed Serto from an image or PDF page in the browser: finds the lines (as `ocr/cut_review.py`) and reads them with the OCR models; the text can be sent on to the transliterator
- `models/` – the two OCR models as ONNX (`serto_ocr` for scans, `serto_ocr_signs` keeping every sign) and their sign lists in `labels.json`; made from `ocr/*.mlmodel` with `cd ocr && .venv/bin/python export_web.py`. Raise `?v=1` in `read.js` when they change
- `test/examples.js` – words whose reading has been agreed: `node test/examples.js`
- `test/parity.js` – checks the JS port matches the Python script: `node test/parity.js`
- `test/roundtrip.js` – checks Latin → Syriac → Latin gives back the same Latin: `node test/roundtrip.js`

Latin → Syriac produces a phonetic pointed spelling (word-initial vowels on Alaph, i/u written with Yodh/Waw, final -o written ܳܐ). Silent letters other than that final Alaph cannot be recovered from the Latin.

When you change the rules in the Python script, make the same change in `transliterate.js` and run the parity test.

The pages load the scripts as `transliterate.js?v=2`. Raise the number in `index.html` and `compare.html` whenever the rules change, so browsers do not keep using an old copy.

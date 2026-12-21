# Syriac Transliterator

Website that transliterates pointed Syriac text into Latin letters and back (Western reading tradition).
Paste text or drop a `.txt` file; everything runs in the browser.

Live: https://ephrem-syr.github.io/syriac-transliterator/

- `index.html` – the web page
- `transliterate.js` – JavaScript port of `syriac_transliterate.py` (used by the page)
- `syriac_transliterate.py` – command-line script with the same rules: `python syriac_transliterate.py input.txt [output.txt]`
- `compare.html` – compares the old and new reading rules; `transliterate-v1.js` holds the old rules for it
- `read.html`, `read.js` – reads printed Serto from an image or PDF page in the browser: finds the lines (as `ocr/cut_review.py`) and reads them with the OCR models; the text can be sent on to the transliterator
- `booklet.html`, `booklet.js`, `booklet-pdf.js` – makes an A5 booklet from the PDF pages of a liturgy book laid out like Madedono (Syriac column, Arabic translation beside it, grey instruction boxes, footnotes): `booklet-pdf.js` reads the PDF's text layer glyph by glyph to find where the Syriac, headings and footnote numbers are; `booklet.js` reads the Syriac with the OCR and the Arabic (stored as pictures in that book) with `arabic-ocr.js`, Waraqa's Arabic line reader fine-tuned for printed liturgy books (`models/arabic_waraqa.onnx`; the reader before it, PaddleOCR's, is on the branch `archive/arabic-ocr-paddle`, and an option to read with Google Cloud Vision on `archive/google-vision-key`); the page lets you choose Latin / Syriac / English / the book's Arabic for the hymns, the introduction, closing notes and their references separately, paste DeepL translations (parts of up to 5000 or 1000 characters; pieces pasted back still in Arabic are refused), print an A5 PDF, fold it into A4 sheets, or download a Word file to edit offline. Syriac words inside the Arabic are kept in place as ⟦…⟧ and go out in Latin; the book's ܫ̄ܘ ܘ ܡ̄ܢ: / ܫ̄ܘ: / ܡ̄ܢ: / (ܓ) become šubḥo w-men: / šubḥo: / men: / (x3)
- `models/` – the two OCR models as ONNX (`serto_ocr` for scans, `serto_ocr_signs` keeping every sign) and their sign lists in `labels.json`; made from `ocr/*.mlmodel` with `cd ocr && .venv/bin/python export_web.py`. Raise `?v=1` in `read.js` when they change
- `test/examples.js` – words whose reading has been agreed: `node test/examples.js`
- `test/parity.js` – checks the JS port matches the Python script: `node test/parity.js`
- `test/roundtrip.js` – checks Latin → Syriac → Latin gives back the same Latin: `node test/roundtrip.js`

Latin → Syriac produces a phonetic pointed spelling (word-initial vowels on Alaph, i/u written with Yodh/Waw, final -o written ܳܐ). Silent letters other than that final Alaph cannot be recovered from the Latin.

When you change the rules in the Python script, make the same change in `transliterate.js` and run the parity test.

The pages load the scripts as `transliterate.js?v=3`. Raise the number in `index.html`, `compare.html` and `booklet.html` whenever the rules change, so browsers do not keep using an old copy.

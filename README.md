# Urdu OCR Benchmark

A small web app that compares how well OCR engines read Urdu. It draws test pages
from short Urdu passages (so the correct text is known exactly), lets several
engines read them, counts the mistakes, and exports the comparison to Excel,
Word and PDF.

Everything runs in the browser. There is no server, no account and no build step.

## What it does

1. **Setup**: choose engines. Tesseract runs on the visitor's own device with no key. Gemini, Google Cloud Vision and Claude need the visitor's own API key.
2. **Test set**: pick fonts (Nastaliq, Naskh), page conditions (clean, scanned, blurred, skewed, low resolution) and text types (prose, numbers and dates, Urdu mixed with English). Visitors can also add their own image with its correct text.
3. **Run**: every page goes through every engine. Raw outputs are stored before scoring.
4. **Results**: character and word error rates by engine, by condition and by text type, plus speed. Scoring rules can be changed and the results re-score instantly. A page viewer shows exactly which letters went wrong.
5. **Export**: Excel workbook, Word report, PDF report, a 1200 × 630 share image and raw JSON.

## Run it locally

Any static file server works:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Publish with GitHub Pages

Repository settings, Pages, deploy from the `main` branch, root folder. The site is
then served at `https://<user>.github.io/urdu-ocr-benchmark/`. Every path in the
app is relative, so it also works from a sub-folder.

## API keys and privacy

- Keys are entered by the visitor and held in memory. They are saved in the visitor's own browser only if "Remember my keys" is ticked.
- A key is sent only to the provider it belongs to, and is never written to an export.
- Do **not** put your own key in this site's files. Anything in a public page can be read by every visitor. If you want to offer a shared key, put a small proxy with its own rate limit in front of the provider and point the engine code at that.
- The Claude engine calls the Messages API straight from the browser using Anthropic's `anthropic-dangerous-direct-browser-access` header. That is fine for a visitor's own key, which is why the app asks for one.
- Test pages are drawn on the device. Pages leave the device only when a hosted engine reads them.

## How scoring works

Both texts are normalised (Unicode NFKC, diacritics and invisible direction marks removed,
look-alike Arabic and Urdu letters unified, all digit styles treated as equal, optional
punctuation removal). The character error rate is the number of single-character edits
needed to turn the output into the correct text, divided by the length of the correct text.
The word error rate is the same over words. Totals are pooled (all edits over all characters),
and failed calls are left out and counted separately. See the Method page in the app.

The **Practice engine** is not a real OCR engine. It copies the correct text and adds random
errors so every screen and export can be tried without a key. It is labelled as simulated everywhere.

## Layout

```
index.html        page frame
css/app.css       styles
js/main.js        routing
js/ui-*.js        the six screens
js/state.js       shared state and saving
js/corpus.js      the 12 test passages
js/render.js      draws the test pages on a canvas
js/engines.js     Tesseract, Gemini, Cloud Vision, Claude, practice engine
js/runner.js      runs pages through engines
js/score.js       normalising, edit distance, character diff
js/model.js       turns raw outputs into summaries
js/charts.js      SVG charts and SVG-to-PNG
js/export.js      Excel, Word, PDF, share image, JSON
vendor/           libraries, served locally (no CDN at run time)
fonts/            Noto Nastaliq Urdu, Noto Naskh Arabic, IBM Plex
```

## Third-party code and fonts

Tesseract.js 5.1.1 and its Urdu model (Apache-2.0), SheetJS Community Edition 0.18.5 (Apache-2.0),
docx 9.17.0 (MIT), jsPDF 4.2.1 (MIT), html2canvas 1.4.1 (MIT). Fonts: Noto Nastaliq Urdu and
Noto Naskh Arabic (SIL Open Font License 1.1), IBM Plex Sans and Mono (SIL Open Font License 1.1).

The Urdu passages were written for this project.

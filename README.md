# Eish PDF 🇿🇦

**For when your PDF says eish.**

Free PDF tools that run entirely in your browser — nothing is uploaded, ever.

| Tool | What it does |
|---|---|
| 👁 **Read** | A quick reader: continuous scroll, zoom, fit width, search with highlighted matches, page jump and a night mode. Open a PDF from a link: paste one, or use `#read?url=https://…` (the other site must allow it). |
| ▦ **Pages** | Organize: drag pages into a new order, turn them, copy them, remove them (or all odd/even ones), reverse, then save a new PDF. |
| 🪄 **Auto split** | Drop one PDF that holds many documents (a batch of statements, letters, payslips) and it works out where each one starts, from patterns: a page counter that starts over ("Page 1"), an identifier that changes ("Student: …", "Account no: …"), an opening heading, or blank separator pages. It shows the patterns it found and its best guess, shades the pages per document, lets you click any page to start or join a document, names each file from what is on its first page (the person's name, an ID or account number, the document type, or a mix: pick the scheme, and edit any name), and downloads everything as one ZIP or as separate files. Scans need OCR first. |
| 🗜 **Compress** | Shrinks the file: removes leftovers and duplicates and re-compresses big pictures to 220, 150 or 100 dpi. Text stays crisp and searchable. |
| 💬 **Comments** | Add notes, highlights, underlines, strike-outs and boxes with a comment; edit or delete the comments already in the PDF; save. |
| 🏅 **Signatures** | Checks the certificate signatures in a PDF: who signed, when, whether the signed content is unchanged, whether the signature is genuine, whether anything was added after it, and the certificate's dates. (No list of trusted authorities in a browser, so it says so rather than promising the signer is who they claim.) |
| 🗄 **PDF/A** | Checks a PDF for archiving (fonts embedded, PDF/A identification, colour profile, no scripts or attachments), repairs what can be repaired (PDF/A-2b identification, sRGB output intent, scripts and attachments removed) and, if fonts can't be embedded, can turn pages into pictures first. A best-effort repair, not a certificate: use a strict checker such as veraPDF to prove compliance. |
| 📝 **Forms** | Fill in fillable PDF fields (text, checkboxes, radio buttons, drop-downs) and optionally lock the answers in. |
| 🖋 **Stamp** | A diagonal watermark (text, size, angle, colour) and page numbers / header / footer (`Page {n} of {total}`), on all pages or just some, with a preview. |
| ▬ **Redact** | Draw boxes and/or list words: the text, pictures and drawings underneath are removed for good and a black box is painted. |
| 🛡 **Protect** | AES-256 password to open, an owner password, permissions (print, copy, edit, comment), and editing of the document info (title, author, subject, keywords). |
| 🔓 **Unlock** | Removes print, copy and edit restrictions from many PDFs at once (drop a whole folder). Files that need an *opening* password ask you for it — passwords are never guessed. Download everything as a ZIP, plus a CSV log of what was changed. |
| 📎 **Merge** | Joins PDFs into one. Drag to reorder. |
| ✂️ **Split** | Every page, page ranges like `1-3, 5, 8-`, or pick pages from thumbnails. |
| ✏️ **Edit** | **Edit text**: click any line of the PDF's own text and retype it. It keeps the same size, colour and position, and reuses the document's embedded font when it has the letters you type (otherwise the closest standard font: Helvetica/Arial, Times or Courier, matching bold/italic). **Scanned pages** are read on the spot (OCR) the moment you pick Edit text, so their lines become clickable too; your new words match the scan's size, ink and paper colour, and the saved PDF is searchable. **Match the scan's look** (on by default): your words are redrawn to look scanned too. Eish PDF tries the line in 560+ open fonts (serif, sans, typewriter, handwriting and headline styles) and keeps the closest, with matching size, width, weight (regular, semi-bold or bold) and slant. **Fonts include BIZ UDMincho, BIZ UDPGothic, Shippori Mincho, Noto Sans SC and Noto Sans Arabic (their Latin letters; licences in font-licenses.txt). Fonts from your own computer** can join the search (Chrome and Edge ask permission; nothing is uploaded), and you can add a font file (.ttf, .otf, .woff). **Sideways, upside-down and tilted scans** are handled: the page is turned the right way up before it's read, each line's own tilt is followed (so curved or crooked pages work), and the redrawn text is tilted back into the scan. **Forms and tables:** table borders are kept, each cell is its own line, and neighbouring cells are never wiped. Scans saved in layers by office copiers (a colour picture with the black text on top as separate masks) are edited on top, so the old text can't show through. Handwriting gets a natural wobble so no two letters are identical. It copies the scan's blur, grain, ink and paper, reuses the scan's own letters and whole words where it can (great for handwriting: a name written once can be reused as the writer wrote it), lets you pick a font yourself if you prefer, and paints the result into the scan picture itself, so nothing looks pasted on. **Spacing too:** letter-spacing and word-spacing are measured from the scan and reproduced, along with size, weight (thickness), slant, width and ink colour. **Layout:** the editing tools sit in a floating column beside the page. **Reading accuracy:** shadows and uneven paper are evened out before reading (on a copy; your scan is untouched), big headline letters are protected from being mistaken for ruled lines, and lines the reader was unsure of get a second look. Pieces of one line (wide typewriter spacing, for example) are joined back together, and clicking text edits the whole paragraph by default (switch to Line any time). Pick the scan's language (English, Afrikaans, isiZulu, isiXhosa) and it's remembered. **Move anything:** drag a text box by its ✥ handle while typing (or Alt + arrow keys), and later drag any edit with **Select** or nudge it with the arrow keys (Shift for bigger steps). Moving an edited line moves the new words; the old line stays removed, and on scans the line is repainted in the scan's look at its new spot. **Paragraphs:** click a paragraph (on real-text PDFs this is the default) and edit all of it in one box; the text reflows into lines in the same font, width, spacing and alignment, and a longer paragraph simply gains lines. Switch between **Paragraph** and **Line** in the bar (scans default to Line, because forms and handwriting are easily grouped wrongly; clean typed paragraphs on a scan reflow well in Paragraph mode). Table rows and cells are never merged. **Add text** with a Word-style bar: font, size, bold, italic, underline, strikethrough, colour, alignment. **Add image**: place a picture or logo, drag to move, pull a corner to resize. **Move area**: click a picture, or drag a box around a letterhead, logo or any part of a page (even inside a scan), to lift it off; the spot is covered with the paper around it, and the piece can be dragged and resized. **Colours**: a full palette, the document's own ink (to go back to it), your recent colours, a custom picker and an eyedropper (Chrome and Edge) to copy any colour on screen. **Sign**: draw, type (handwriting fonts) or upload your signature, then place and resize it; recent signatures are remembered on your device. **Digital signature (optional):** seal the saved PDF with your certificate (.p12/.pfx), or create a test certificate; PDF readers then show who signed and flag any later changes. Also draw freehand, highlight, and **erase** (content is truly removed, not just covered). Rotate, delete and reorder pages. Zoom, full-screen editing, undo with Ctrl+Z. |
| ⇄ **Convert** | **To PDF:** Word (.docx: headings, bold, lists, tables, pictures), Excel (.xlsx: every sheet as a table, dates, merged cells, wide sheets on landscape pages), PowerPoint (.pptx: titles, bullets, text boxes and pictures in place on widescreen pages), pictures (JPG, PNG, WebP, SVG, GIF, BMP, TIFF; A4 or fit-to-picture pages), text, Markdown, web pages, EPUB, XPS, CBZ. Combine everything into one PDF, or one PDF per file. **From PDF:** Word, PNG/JPG per page, plain text, or a web page. **Word comes in two layouts.** *Exact layout* (the default) keeps the document as it was: every PDF page becomes one Word page, each line sits where it was (same size, font, colour, bold and indent, with wrapped paragraphs keeping their line breaks), tables are rebuilt from their ruled lines with merged cells, the borders each cell really has, shading and exact row heights, and coloured bars, logos and signatures are placed where they were. **Scanned pages** are read on your device (OCR, in the scan language you pick) and written in the font you choose; table lines, shading, bold, coloured text, logos and signatures are worked out from the scan itself. **Keep pages as pictures** (for example a page signed by a minister or MEC) puts those pages in exactly as they look. *Flowing text* gives simpler paragraphs that are easier to rewrite. |
| ⚖ **Compare** | See what's different between 2–10 PDFs. Pick the original as the base (★): each other PDF gets a similarity score, words added/removed, a "where they differ" table lining up every change across all files, a word-by-word view, and a visual mode that highlights changed areas (works on scans too). Download the comparison as a PDF report. |
| 🔍 **OCR** | Makes scanned PDFs searchable: an invisible text layer is added under each page, so you can search, select and copy, while the page looks exactly the same. English, Afrikaans, isiZulu and isiXhosa (Zulu and Xhosa are read with the Latin-letter model and no English dictionary, since Tesseract has no models for them yet). Handles many files at once and skips pages that already have text. **Tidy first** (optional): straightens a crooked scan, evens out shadows and whitens the paper, or goes to pure black and white (smallest files), which makes the reading much more accurate. |

The home page shows every tool as a tile; tools are grouped in a sidebar. The mascot is the Eish PDF icon: its bucket hat moves on its own, it blinks, and its eyes follow your pointer.

Made by **Mduduzi Gwija**.

## If it says the PDF engine failed

The engine (MuPDF, as a WebAssembly file) loads when the page opens. If it can't, Eish PDF now says why and tries again on the next action. The usual causes: the page was left open during an update (it reloads itself once), a work network or PC that blocks `.wasm` files (ask IT to allow this site, or try another network), or a browser with WebAssembly switched off (iPhone Lockdown Mode, some enhanced-security modes).

## Privacy

All processing happens on your device, in a background Web Worker running
[MuPDF](https://mupdf.com/) compiled to WebAssembly, plus
[Tesseract.js](https://tesseract.projectnaptha.com/) for OCR. Your files are never
sent anywhere. The OCR engine and language data are served from this site itself
(copied into `public/ocr` by `scripts/copy-ocr-assets.mjs`), not from a third party.

## Run it locally

You need [Node.js](https://nodejs.org/) 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine unit tests
npm run build      # production build in dist/
```

## Deploying (free, GitHub Pages)

1. Push this repository to GitHub.
2. In the repository go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` runs the tests and publishes the site to
   `https://<your-username>.github.io/eish-pdf/`.

## Project layout

```
src/core/pdf.ts      PDF engine: inspect, unlock, merge, split, edit, render (MuPDF)
src/core/ranges.ts   page-range parsing ("1-3, 5, 8-")
src/core/text.ts     reading text lines; writing text in matching or chosen fonts; OCR text layer
src/core/ocrwords.ts converts OCR results to page positions
src/core/scanimage.ts reads a scanned page's picture and writes edited pixels back into it
src/scan/            redraws scanned lines in the scan's own look (font matching, blur, grain, reused letters)
src/core/compare.ts  text comparison (Myers diff on lines, then words)
src/core/convert.ts  to-PDF and from-PDF conversions; src/core/docx.ts writes Word files
src/core/exactlayout.ts  exact-layout Word: finds tables in ruled lines, places text in cells, groups rows and paragraphs
src/core/exactdocx.ts    writes the exact-layout Word file (a Word page per PDF page, exact line heights and row heights)
src/core/exactread.ts    reads a real-text PDF page for it: lines with fonts, ruled lines, shading, pictures
src/scan/exactscan.ts    reads a scanned page for it (OCR); src/scan/layoutpixels.ts and ocrtidy.ts do the pixel and OCR clean-up
src/core/slides.ts   draws PowerPoint slides as PDF pages
src/convert/         reads Word (via Mammoth), Excel and PowerPoint files in the browser
src/core/worker.ts   runs the engine off the main thread
src/ocr/engine.ts    loads Tesseract on first use
src/core/client.ts   promise API the UI uses to talk to the worker
src/core/autosplit.ts finds where one document ends and the next begins (patterns in each page's text)
src/core/pageops.ts  organize, compress, redact, protect, stamp, forms, properties, search
src/sign/validate.ts   checks PDF signatures (digest, signature, coverage, certificate)
src/scan/clean.ts    scan tidy-up: skew detection, straightening, whitening, black and white
src/tools/           one screen per tool (+ shell.ts, the shared open/password/result frame)
src/ui/              mascot, confetti, drop zone, thumbnails, helpers
tests/               unit tests (Vitest)
```

## Responsible use

Only unlock files you are entitled to use. Eish PDF removes *permission*
restrictions; it does not crack opening passwords.

## Licence

Copyright © 2026 Mduduzi Gwija.

Eish PDF is free software under the **GNU Affero General Public License v3.0 or later**
(see [LICENSE](LICENSE)). It uses MuPDF © Artifex Software, Inc., also AGPL-3.0,
Tesseract.js (Apache-2.0), node-forge (BSD-3-Clause) for certificate signatures, Mammoth (BSD-2-Clause), and the Great Vibes, Dancing Script and Caveat fonts (SIL Open Font License) for typed signatures. Scanned text is redrawn with 39 open fonts from Fontsource: Homemade Apple, Just Another Hand, Roboto Slab, Satisfy and Special Elite (Apache-2.0), and the rest (Tinos, Arimo, Cousine, Carlito, Caladea, Gelasio, DejaVu Sans, EB Garamond, Caveat and others) under the SIL Open Font License, as packaged. The test suite includes the DejaVu Sans font (free licence,
see `tests/fonts/DejaVu-LICENSE.txt`).
If you host a modified version, you must share its source code too.

## Versions and releases

Eish PDF uses version numbers `MAJOR.MINOR.PATCH` (see [CHANGELOG.md](CHANGELOG.md) for what each part means and what changed in every version). The live site shows its version at the bottom of the page; it links to that version's release notes.

**While working on something:** add a line about it under `## [Unreleased]` in CHANGELOG.md, written for the people who use the app.

**To release a new version:**

1. In CHANGELOG.md, rename `## [Unreleased]` to the new version and today's date, e.g. `## [0.3.0] - 2026-12-08`, and add a fresh empty `## [Unreleased]` above it.
2. Set the same version in package.json: `npm version 0.3.0 --no-git-tag-version`.
3. Merge to `main`. The deploy workflow tests, publishes the site, then tags `v0.3.0` and creates the GitHub release from the CHANGELOG notes.

The tests fail if package.json's version has no CHANGELOG section, so a release can't go out without notes. `npm run release-notes` prints the notes for the current version.

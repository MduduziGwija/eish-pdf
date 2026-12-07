# Changelog

Every version of Eish PDF, newest first. The live site shows its version at the bottom of the page.

Versions are `MAJOR.MINOR.PATCH`:

- **PATCH** (0.2.**1**): fixes only, nothing new to learn.
- **MINOR** (0.**3**.0): something new (a tool, an option, a format).
- **MAJOR** (**1**.0.0): something works differently than before, or something was removed.

While the version starts with 0, the app is still finding its shape. 1.0.0 is the first version we call stable.

New work is listed under **Unreleased** until it ships with a version.

## [Unreleased]

## [0.2.0] - 2026-12-07

### Added
- **PDF to Word: Exact layout** (now the default). Every PDF page becomes one Word page, with each line where it was (same size, font, colour, bold and indent) and wrapped paragraphs keeping their line breaks. Tables are rebuilt from their ruled lines, with merged cells, the borders each cell really has, shading and exact row heights. Coloured bars, logos and signatures are placed where they were.
- Scanned pages are read on your device (OCR) for Exact layout, with a choice of font and scan language.
- **Keep pages as pictures**, for pages that must stay exactly as they are (for example a page signed by a minister or MEC).
- The version number is shown at the bottom of the page and links to its release notes.

### Fixed
- PDF to Word (Flowing text) lost the text of scans saved in layers (a background picture with the text stored separately), leaving faint, empty-looking pages.

## [0.1.0]

Everything before version numbers were tracked.

### Added
- The browser PDF tools: Read, Pages, Auto split, Compress, Comments, Signatures, PDF/A, Forms, Stamp, Redact, Protect, Unlock, Merge, Split, Edit, Convert, Compare and OCR. Files never leave the device.

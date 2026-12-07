import { strFromU8, unzipSync } from "fflate";
import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { buildExactDocx, solidPng } from "../src/core/exactdocx";
import { fillsToRules, findTables, paragraphs, planPage, rows, segments, type XLine, type XPage, type XRule } from "../src/core/exactlayout";
import { readExactPage } from "../src/core/exactread";
import { lineSize, snapValues, splitByBaseline } from "../src/scan/ocrtidy";
import { inkPlane, pictureAreas, ruleSegments, tintedAreas, tightBox } from "../src/scan/layoutpixels";
import type { OcrLine } from "../src/core/ocrwords";

const rule = (x0: number, y0: number, x1: number, y1: number): XRule => ({ x0, y0, x1, y1, width: 0.5, color: "000000" });
const line = (text: string, x: number, baseline: number, size = 10, width = text.length * size * 0.5): XLine => ({
  runs: [{ text, size }],
  bbox: [x, baseline - size * 0.75, x + width, baseline + size * 0.2],
  baseline,
  size,
});
/** A 2×2 grid at x 100–300, y 100–160, whose top row is one merged cell. */
const grid = () => [rule(100, 100, 300, 100), rule(100, 130, 300, 130), rule(100, 160, 300, 160), rule(100, 100, 100, 160), rule(300, 100, 300, 160), rule(200, 130, 200, 160)];
const docXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["word/document.xml"]);

describe("exact layout: geometry", () => {
  it("joins pieces of the same ruled line", () => {
    const { h, v } = segments([rule(10, 50, 60, 50), rule(61, 50.4, 120, 50.4), rule(30, 10, 30.5, 90)]);
    expect(h).toHaveLength(1);
    expect(h[0].x0).toBe(10);
    expect(h[0].x1).toBe(120);
    expect(v).toHaveLength(1);
  });

  it("treats thin filled boxes as borders", () => {
    const { rules, fills } = fillsToRules([{ box: [10, 10, 200, 10.8], color: "000000" }, { box: [10, 20, 200, 60], color: "bdd7ee" }]);
    expect(rules).toHaveLength(1);
    expect(fills).toHaveLength(1);
  });

  it("finds a table with a merged cell and only the borders it has", () => {
    const { h, v } = segments(grid());
    const { tables, loose } = findTables(h, v);
    expect(tables).toHaveLength(1);
    expect(loose.h).toHaveLength(0);
    const t = tables[0];
    expect(t.xs.map(Math.round)).toEqual([100, 200, 300]);
    expect(t.ys.map(Math.round)).toEqual([100, 130, 160]);
    expect(t.cells).toHaveLength(3);
    const top = t.cells.find((c) => c.r0 === 0)!;
    expect([top.c0, top.c1]).toEqual([0, 1]);
    expect(top.top && top.bottom && top.left && top.right).toBeTruthy();
  });

  it("leaves a lone underline out of tables", () => {
    const { h, v } = segments([...grid(), rule(100, 400, 250, 400)]);
    const { tables, loose } = findTables(h, v);
    expect(tables).toHaveLength(1);
    expect(loose.h).toHaveLength(1);
  });

  it("puts text and shading in their cells", () => {
    const page: XPage = { width: 595, height: 842, lines: [line("Label", 105, 150), line("Value", 205, 150), line("Free text", 100, 300)], rules: grid(), fills: [{ box: [100, 130, 200, 160], color: "d9d9d9" }], pictures: [] };
    const plan = planPage(page);
    expect(plan.tables).toHaveLength(1);
    expect(plan.lines.map((l) => l.runs[0].text)).toEqual(["Free text"]);
    const shaded = plan.tables[0].cells.find((c) => c.fill)!;
    expect(shaded.fill).toBe("d9d9d9");
    expect(shaded.lines[0].runs[0].text).toBe("Label");
  });

  it("joins wrapped lines into one justified paragraph and keeps labels and values on one row", () => {
    const left = 50;
    const right = 450;
    const ls = [line("first line of a paragraph", 50, 100, 10, 400), line("second line of it", 50, 112.3, 10, 399), line("last", 50, 124.6, 10, 60)];
    const ps = paragraphs(rows(ls), left, right);
    expect(ps).toHaveLength(1);
    expect(ps[0].rows).toHaveLength(3);
    expect(ps[0].align).toBe("both");
    expect(ps[0].lineHeight).toBeCloseTo(12.3, 1);
    const pair = rows([line("Signature:", 50, 200), line("Date", 400, 200.5)]);
    expect(pair).toHaveLength(1);
    expect(pair[0].items).toHaveLength(2);
  });

  it("finds an underline under text instead of drawing a separate line", () => {
    const l = line("www.example.co.za", 200, 500);
    const plan = planPage({ width: 595, height: 842, lines: [l], rules: [rule(200, 501.5, 200 + (l.bbox[2] - l.bbox[0]), 501.5)], fills: [], pictures: [] });
    expect(plan.decor).toHaveLength(0);
    expect(plan.lines[0].runs[0].underline).toBe(true);
  });
});

describe("exact layout: Word file", () => {
  const pages: XPage[] = [
    { width: 595, height: 842, lines: [line("Heading", 72, 80, 14), line("Label", 105, 150), line("Value", 205, 150)], rules: grid(), fills: [{ box: [72, 40, 520, 46], color: "4a90c2" }], pictures: [] },
    { width: 595, height: 842, lines: [line("Second page", 72, 100)], rules: [], fills: [], pictures: [] },
    { width: 842, height: 595, lines: [], rules: [], fills: [], pictures: [], image: solidPng("ffffff") },
  ];
  const bytes = buildExactDocx(pages, { title: "Test", defaultFont: "Century Gothic" });
  const xml = docXml(bytes);

  it("starts every PDF page on a new Word page", () => {
    const breaks = (xml.match(/<w:pageBreakBefore\/>/g) ?? []).length;
    const sections = (xml.match(/<w:sectPr>/g) ?? []).length;
    // Page 2 has a break; page 3 is a new (landscape) section.
    expect(breaks).toBe(1);
    expect(sections).toBe(2);
    expect(xml).toContain('w:orient="landscape"');
  });

  it("writes tables with exact rows, merged cells and per-cell borders", () => {
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toMatch(/<w:trHeight w:val="600" w:hRule="exact"\/>/);
    expect(xml).toContain('w:lineRule="exact"');
  });

  it("places bars and kept pages as pictures, and uses the chosen font", () => {
    const files = unzipSync(bytes);
    expect(Object.keys(files).filter((f) => f.startsWith("word/media/"))).toHaveLength(2);
    expect(xml).toContain("<wp:anchor");
    expect(strFromU8(files["word/styles.xml"])).toContain('w:ascii="Century Gothic"');
  });

  it("makes a valid tiny PNG for colours", () => {
    const png = solidPng("bdd7ee");
    const pix = new mupdf.Image(png).toPixmap();
    expect(pix.getWidth()).toBe(1);
    expect([...pix.getPixels().slice(0, 3)]).toEqual([0xbd, 0xd7, 0xee]);
  });
});

describe("exact layout: reading a real PDF", () => {
  it("reads a ruled, shaded table and text from a PDF page", () => {
    const doc = new mupdf.PDFDocument();
    const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
    const res = doc.addObject({ Font: { F1: font } });
    // Page space y runs up in PDF content: 842 - y.
    const content = [
      "0.85 0.85 0.85 rg 100 682 100 30 re f",
      "0 G 0.5 w 100 712 m 300 712 l S 100 682 m 300 682 l S 100 652 m 300 652 l S",
      "100 712 m 100 652 l S 200 712 m 200 652 l S 300 712 m 300 652 l S",
      "0 g BT /F1 10 Tf 105 692 Td (Name) Tj ET BT /F1 10 Tf 205 692 Td (Thandi) Tj ET",
      "BT /F1 12 Tf 72 760 Td (Title) Tj ET",
    ].join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, content));
    const page = readExactPage(doc, 0);
    expect(page.scanLike).toBe(false);
    expect(page.lines.map((l) => l.runs.map((r) => r.text).join(""))).toEqual(expect.arrayContaining(["Title", "Name", "Thandi"]));
    const plan = planPage(page);
    expect(plan.tables).toHaveLength(1);
    expect(plan.tables[0].cells).toHaveLength(4);
    expect(plan.tables[0].cells.some((c) => c.fill === "d9d9d9")).toBe(true);
    const out = docXml(buildExactDocx([page]));
    expect(out).toContain("Thandi");
    expect(out).toContain('w:fill="d9d9d9"');
    doc.destroy();
  });
});

describe("exact layout: scans", () => {
  const word = (text: string, x: number, baseline: number, top: number) => ({ text, bbox: [x, top, x + 30, baseline] as [number, number, number, number], baseline, confidence: 90 });

  it("splits an OCR line that holds two rows of a table", () => {
    const l: OcrLine = { text: "a b", bbox: [0, 0, 100, 40], origin: [0, 10], size: 30, words: [word("Label", 0, 10, 2.8), word("Next", 0, 30, 22.8)], letters: [], angle: 0 };
    const out = splitByBaseline([l]);
    expect(out).toHaveLength(2);
    expect(out[0].size).toBe(10);
  });

  it("measures size from letter height, minus the scan's ink bleed, and snaps to common sizes", () => {
    expect(lineSize([{ text: "Administrative", rise: 7.75 }])).toBe(10);
    expect(snapValues([10, 10.5, 9.5, 16, 10], [5, 3, 2, 1, 4])).toEqual([10, 10, 10, 16, 10]);
  });

  it("finds ruled lines, shading, pictures and tight ink boxes in pixels", () => {
    const w = 300;
    const h = 200;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    const paint = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * w + x) * 4);
    };
    paint(20, 40, 280, 42, [0, 0, 0]); // a rule
    paint(20, 60, 120, 100, [189, 215, 238]); // a shaded box
    paint(200, 120, 240, 160, [30, 30, 30]); // a blob (logo)
    paint(40, 150, 90, 158, [0, 0, 0]); // "text"
    const img = { w, h, data };
    const { ink, paper } = inkPlane(img);
    const mask = new Uint8Array(w * h);
    for (let x = 20; x < 280; x++) for (const y of [40, 41]) mask[y * w + x] = 1;
    const rules = ruleSegments(mask, img, 1, 28);
    expect(rules).toHaveLength(1);
    expect(rules[0].x1 - rules[0].x0).toBe(260);
    const tints = tintedAreas(img, ink, paper, 1);
    expect(tints).toHaveLength(1);
    expect(tints[0].color).toBe("bdd7ee");
    const pics = pictureAreas(img, ink, mask, 1, [[40, 150, 90, 158]]);
    expect(pics).toHaveLength(1);
    expect(pics[0][0]).toBeCloseTo(200, 0);
    expect(tightBox(img, ink, [30, 140, 100, 170], 1)).toEqual([30, 150, 100, 158]);
  });
});

describe("flowing Word: layered scans", () => {
  it("keeps text that a scan stores as a separate mask over its background picture", async () => {
    const { pdfToDocx } = await import("../src/core/convert");
    const doc = new mupdf.PDFDocument();
    // A pale full-page background picture, and black "text" drawn as an image mask (how many scanners save pages).
    const bg = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 20, 20], false);
    bg.clear(235);
    const mask = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 20, 20], false);
    mask.clear(255);
    const mp = mask.getPixels();
    for (let i = 0; i < 400; i++) if (i % 20 < 10) mp[i] = 0;
    const res = doc.addObject({ XObject: { Bg: doc.addImage(new mupdf.Image(bg)), M: doc.addImage(new mupdf.Image(mask.asPNG())) } });
    doc.insertPage(-1, doc.addPage([0, 0, 200, 200], 0, res, "q 200 0 0 200 0 0 cm /Bg Do Q q 0 g 200 0 0 200 0 0 cm /M Do Q"));
    const out = unzipSync(pdfToDocx({ bytes: doc.saveToBuffer("").asUint8Array() }, "t"));
    const media = Object.keys(out).filter((f) => f.startsWith("word/media/"));
    expect(media).toHaveLength(1);
    const pix = new mupdf.Image(out[media[0]]).toPixmap();
    // The picture in Word has dark pixels (the masked "text"), not just the pale background.
    const px = pix.getPixels();
    let dark = 0;
    for (let i = 0; i < px.length; i += pix.getNumberOfComponents()) if (px[i] < 100) dark++;
    expect(dark).toBeGreaterThan(0);
    doc.destroy();
  });
});

describe("scans: bullets and fonts", () => {
  const w = (text: string, x0: number, x1: number) => ({ text, bbox: [x0, 90, x1, 102] as [number, number, number, number], baseline: 100, confidence: 80 });
  it("turns a smudged bullet read as a letter back into a bullet", async () => {
    const { fixBullets } = await import("../src/scan/ocrtidy");
    const line = (first: string, x1: number) => ({ text: "", bbox: [10, 90, 200, 102] as [number, number, number, number], origin: [10, 100] as [number, number], size: 10, words: [w(first, 10, x1), w("Liaise", 25, 60), w("with", 63, 80)], letters: [], angle: 0 });
    expect(fixBullets([line("e", 14)])[0].text).toBe("• Liaise with");
    expect(fixBullets([line("e", 14)])[0].words[0].text).toBe("•");
    // A real word, or a letter right up against the next word, stays.
    expect(fixBullets([line("A", 14)])[0].words[0].text).toBe("A");
    expect(fixBullets([{ ...line("e", 14), words: [w("e", 10, 14), w("mail", 15, 40)] }])[0].words[0].text).toBe("e");
  });

  it("picks the font whose widths fit the scanned lines", async () => {
    const { pickFont } = await import("../src/scan/ocrtidy");
    const wide = (t: string) => t.length * 0.6;
    const narrow = (t: string) => t.length * 0.5;
    const samples = ["Administrative Clerk", "Strategy, Planning and Coordination", "Compliance Monitoring", "Western Cape"].map((text) => ({ text, size: 10, width: wide(text) * 10 * 1.02 }));
    expect(pickFont(samples, { Arial: narrow, "Century Gothic": wide })).toBe("Century Gothic");
    expect(pickFont(samples.slice(0, 2), { Arial: narrow })).toBeNull();
  });
});

describe("scans: size and width fixes", () => {
  it("gives a misjudged line the size of the lines around it", async () => {
    const { smoothSizes } = await import("../src/scan/ocrtidy");
    const l = (baseline: number, size: number) => ({ bbox: [50, baseline - 8, 300, baseline + 2] as [number, number, number, number], baseline, size });
    expect(smoothSizes([l(100, 10), l(112.3, 14), l(124.6, 10), l(136.9, 10)])).toEqual([10, 10, 10, 10]);
    // One odd neighbour isn't enough to change a line.
    expect(smoothSizes([l(100, 10), l(112.3, 16)])).toEqual([10, 16]);
    // A heading on its own stays big.
    expect(smoothSizes([l(100, 16), l(160, 10)])).toEqual([16, 10]);
  });

  it("writes letter spacing for scanned lines", () => {
    const xml = docXml(buildExactDocx([{ width: 595, height: 842, lines: [{ runs: [{ text: "Squeezed", size: 10, spacing: -0.3 }], bbox: [72, 92, 150, 102], baseline: 100, size: 10 }], rules: [], fills: [], pictures: [] }]));
    expect(xml).toContain('<w:spacing w:val="-6"/>');
  });
});

describe("scans: rows the reader ran together, and words on pictures", () => {
  const word = (text: string, x: number, top: number, bottom: number, baseline = 112) => ({ text, bbox: [x, top, x + 40, bottom] as [number, number, number, number], baseline, confidence: 90 });
  it("splits a line by where its words really are, even when they share one baseline", async () => {
    const { splitByBaseline } = await import("../src/scan/ocrtidy");
    const l = { text: "", bbox: [0, 90, 300, 112] as [number, number, number, number], origin: [0, 112] as [number, number], size: 10, words: [word("Draft", 0, 90.8, 98), word("Liaise", 20, 103, 112), word("with", 70, 104.8, 112)], letters: [], angle: 0 };
    const out = splitByBaseline([l]);
    expect(out.map((x) => x.text)).toEqual(["Draft", "Liaise with"]);
    expect(out[0].origin[1]).toBeCloseTo(98, 0);
  });
  it("takes out words that sit on a picture", async () => {
    const { withoutWordsIn } = await import("../src/scan/ocrtidy");
    const l = { text: "2 www.example.co.za", bbox: [20, 820, 300, 830] as [number, number, number, number], origin: [20, 830] as [number, number], size: 8, words: [word("2", 20, 820, 830, 830), word("www.example.co.za", 200, 820, 830, 830)], letters: [], angle: 0 };
    expect(withoutWordsIn([l], [[15, 815, 45, 835]])[0].text).toBe("www.example.co.za");
    expect(withoutWordsIn([l], [[0, 800, 600, 840]])).toHaveLength(0);
  });
});

describe("scans: gaps and tight lines", () => {
  const word = (text: string, x0: number, x1: number) => ({ text, bbox: [x0, 820, x1, 830] as [number, number, number, number], baseline: 830, confidence: 90 });
  it("splits a line at a wide gap and drops a stray symbol", async () => {
    const { splitAtGaps } = await import("../src/scan/ocrtidy");
    const l = { text: "@ www.example.co.za", bbox: [12, 820, 330, 830] as [number, number, number, number], origin: [12, 830] as [number, number], size: 8, words: [word("@", 12, 24), word("www.example.co.za", 240, 330)], letters: [], angle: 0 };
    const out = splitAtGaps([l]);
    expect(out.map((x) => x.text)).toEqual(["www.example.co.za"]);
    expect(out[0].bbox[0]).toBe(240);
  });
  it("keeps a line from being taller than the room to the next", () => {
    const ps = paragraphs(rows([line("one", 50, 100, 11, 100), line("two", 50, 112.3, 10, 100)]), 50, 450);
    expect(ps[0].lineHeight).toBeCloseTo(12.3, 1);
  });
});

describe("exact layout: first line in a tight cell", () => {
  it("shortens the line box instead of pushing the text down", () => {
    // Cell top at y 100, baseline only 8pt below it: a full 12.2pt line box would start above the cell.
    const page: XPage = { width: 595, height: 842, lines: [line("Tight", 105, 108)], rules: [rule(100, 100, 300, 100), rule(100, 130, 300, 130), rule(100, 100, 100, 130), rule(300, 100, 300, 130)], fills: [], pictures: [] };
    const xml = docXml(buildExactDocx([page]));
    const m = xml.match(/<w:spacing w:before="(\d+)" w:after="0" w:line="(\d+)" w:lineRule="exact"\/>(?:(?!<w:spacing).)*Tight/);
    expect(m).toBeTruthy();
    // Baseline 108 + 0.22×10 descent − cell top 100 = 10.2pt.
    expect(Number(m![2])).toBe(204);
  });
});

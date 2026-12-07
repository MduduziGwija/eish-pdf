// Lays out one scanned page for the exact-layout Word conversion: OCR lines tidied,
// pictures (logos, signatures, stamps) cut out, sizes, weights, colours and the
// font worked out from the scan. Pure (no DOM), so the tests run the same code as the app.
import type { Box, XLine, XPage, XPicture } from "../core/exactlayout";
import { linesFromBlocks, splitLinesAtRules, type TesseractBlock } from "../core/ocrwords";
import { dotAreas, inkPlane, inkStyle, pictureAreas, ruleSegments, tightBox, tintedAreas, type Rgba } from "./layoutpixels";
import { lineSize, pickFont, smoothSizes, snapValues, tidyOcrLines, withoutWordsIn } from "./ocrtidy";

/** Font choice meaning "work it out from the scan". */
export const AUTO_FONT = "auto";

export interface ScanInput {
  /** Page size, points. */
  width: number;
  height: number;
  /** Pixels per point of `img`. */
  scale: number;
  /** The page as rendered. */
  img: Rgba;
  /** Mask of ruled-line pixels (src/scan/page.ts withoutRules). */
  rules: Uint8Array;
  /** OCR result for the page with the ruled lines painted out. */
  blocks: TesseractBlock[];
  /** A font name, or AUTO_FONT. */
  font: string;
  /** Width of text at 1pt for each font installed (by name). */
  measurers: Record<string, (text: string) => number>;
  /** Cuts a box (points) out of the page as a PNG. */
  crop: (box: Box) => Promise<Uint8Array | null>;
}

export async function layoutScan(input: ScanInput): Promise<XPage> {
  const { width, height, scale, img, rules, blocks, measurers, crop } = input;
  let font = input.font;
  const found = tidyOcrLines((splitLinesAtRules(linesFromBlocks(blocks as TesseractBlock[], scale), rules, img.w, img.h, scale)));
  const { ink, paper } = inkPlane(img);

  // Pictures: ink that isn't a sure word or a ruled line. A short line of words right beside one (the name in a logo) joins it.
  const sure = found.flatMap((l) => l.words.filter((w) => (w.confidence ?? 0) >= 60).map((w) => w.bbox as Box));
  const absorbed = new Set<(typeof found)[number]>();
  const boxes = pictureAreas(img, ink, rules, scale, sure).map((b) => {
    let box = b;
    for (const l of found) {
      const gap = Math.max(l.bbox[0] - box[2], box[0] - l.bbox[2]);
      if (l.words.length <= 4 && gap > -1 && gap <= l.size * 0.8 && l.bbox[1] >= box[1] - 2 && l.bbox[3] <= box[3] + 2) {
        box = [Math.min(box[0], l.bbox[0]), Math.min(box[1], l.bbox[1]), Math.max(box[2], l.bbox[2]), Math.max(box[3], l.bbox[3])];
        absorbed.add(l);
      }
    }
    return box;
  });
  // Words on a picture (the number on a page-number dot) belong to the picture.
  const ocr = withoutWordsIn(found.filter((l) => !absorbed.has(l)), boxes);
  const pictures: XPicture[] = [];
  for (const b of boxes) {
    const bytes = await crop(b);
    if (bytes) pictures.push({ box: b, png: bytes });
  }

  // Weight: bold lines carry clearly more ink for their size than the page's usual text.
  const styles = ocr.map((l) => inkStyle(img, ink, l.bbox, scale));
  const weights = styles.map((s) => s.weight).filter((w) => w > 0).sort((a, b) => a - b);
  const usual = weights[Math.floor(weights.length / 2)] ?? 0;
  // Sizes from each word's real letter height (OCR boxes carry a little padding), snapped to the page's common sizes.
  const measured = ocr.map((l) => lineSize(l.words.map((w) => ({ text: w.text, rise: w.baseline - tightBox(img, ink, w.bbox as Box, scale)[1] }))) || l.size);
  // "auto": use the installed font whose letter widths match the scan.
  if (font === AUTO_FONT) {
    font = pickFont(ocr.map((l, i) => ({ text: l.text, width: l.bbox[2] - l.bbox[0], size: measured[i] })), measurers) ?? "Arial";
  }
  // When the chosen font is on this computer, a line's width pins its size down better than letter heights.
  const fit = measurers[font] ?? null;
  const sized = fit
    ? measured.map((m, i) => {
        // Measure without a leading bullet: it sits apart from the text.
        const ws = ocr[i].words[0]?.text === "•" ? ocr[i].words.slice(1) : ocr[i].words;
        const l = { text: ws.map((w) => w.text).join(" "), bbox: [ws[0]?.bbox[0] ?? 0, 0, ocr[i].bbox[2], 0] };
        const byWidth = (l.bbox[2] - l.bbox[0]) / fit(l.text);
        // Justified lines are stretched, so width can only overstate the size: it's an upper limit.
        return l.text.length >= 6 && Math.abs(byWidth - m) <= m * 0.25 ? Math.min(m, Math.round(byWidth * 2) / 2) : m;
      })
    : measured;
  const snapped = snapValues(sized, ocr.map((l) => l.words.length));
  const sizes = smoothSizes(ocr.map((l, i) => ({ bbox: l.bbox, baseline: l.origin[1], size: snapped[i] })));
  // Letter spacing that makes each line exactly as wide as on the page, so it lands and wraps the same.
  const spacingOf = (l: (typeof ocr)[number], size: number) => {
    if (!fit || l.text.length < 4) return undefined;
    const extra = (l.bbox[2] - l.bbox[0] - fit(l.text) * size) / (l.text.length - 1);
    // Big differences mean the box isn't just this text (a mark beside it): leave those alone.
    return Math.abs(extra) < 0.05 || Math.abs(extra) > 0.4 ? undefined : Math.round(extra * 20) / 20;
  };
  const sizeOf = (l: (typeof ocr)[number]) => sizes[ocr.indexOf(l)];
  const spacingFor = (text: string, bbox: Box, size: number) => {
    if (!fit || text.length < 4) return undefined;
    const extra = (bbox[2] - bbox[0] - fit(text) * size) / (text.length - 1);
    return Math.abs(extra) < 0.05 || Math.abs(extra) > 0.4 ? undefined : Math.round(extra * 20) / 20;
  };
  const made: XLine[] = ocr.map((l, i) => ({
    runs: [{ text: l.text, size: sizeOf(l), spacing: spacingOf(l, sizeOf(l)), bold: usual > 0 && styles[i].weight > usual * 1.3, color: styles[i].color, font }],
    bbox: l.bbox,
    baseline: l.origin[1],
    size: sizeOf(l),
  }));
  // Bullets: a "•" the reader kept becomes its own piece (so the text after it starts where it did),
  // and dots it skipped are put back in front of their lines.
  const lines: XLine[] = [];
  made.forEach((x, i) => {
    const l = ocr[i];
    const [first, second] = l.words;
    if (first?.text === "•" && second) {
      const rest = l.words.slice(1);
      const text = rest.map((w) => w.text).join(" ");
      const bbox: Box = [second.bbox[0], Math.min(...rest.map((w) => w.bbox[1])), l.bbox[2], Math.max(...rest.map((w) => w.bbox[3]))];
      lines.push({ ...x, runs: [{ ...x.runs[0], text: "•", spacing: undefined, bold: false }], bbox: first.bbox as Box });
      lines.push({ ...x, runs: [{ ...x.runs[0], text, spacing: spacingFor(text, bbox, x.size) }], bbox });
    } else lines.push(x);
  });
  const sureBoxes = ocr.flatMap((l) => l.words.map((w) => w.bbox as Box));
  for (const d of dotAreas(img, ink, rules, scale, sureBoxes)) {
    if (boxes.some((b) => d[0] >= b[0] && d[2] <= b[2] && d[1] >= b[1] && d[3] <= b[3])) continue;
    const cy = (d[1] + d[3]) / 2;
    const line = lines.find((l) => l.runs[0].text !== "•" && cy >= l.bbox[1] && cy <= l.baseline && d[2] < l.bbox[0] && l.bbox[0] - d[2] <= l.size * 3);
    if (!line || lines.some((l) => l.runs[0].text === "•" && Math.abs(l.baseline - line.baseline) < 2 && l.bbox[0] < line.bbox[0])) continue;
    lines.push({ runs: [{ ...line.runs[0], text: "•", spacing: undefined, bold: false }], bbox: d, baseline: line.baseline, size: line.size });
  }
  return { width, height, lines, rules: ruleSegments(rules, img, scale, Math.round(28 * scale)), fills: tintedAreas(img, ink, paper, scale), pictures };
}


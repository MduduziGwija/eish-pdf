// Reads a scanned page for the "exact layout" Word conversion: OCR for the text,
// then the page's ruled lines, shading, pictures and the weight and colour of each line.
import { pdf } from "../core/client";
import type { Box, XLine, XPage, XPicture } from "../core/exactlayout";
import { fixBullets, lineSize, pickFont, smoothSizes, snapValues, tidyOcrLines } from "./ocrtidy";
import { linesFromBlocks, splitLinesAtRules, type TesseractBlock } from "../core/ocrwords";
import type { OcrEngine } from "../ocr/engine";
import { inkPlane, inkStyle, pictureAreas, tightBox, ruleSegments, tintedAreas, type Rgba } from "./layoutpixels";
import { withoutRules } from "./page";

/** Font choice meaning "work it out from the scan". */
export const AUTO_FONT = "auto";
/** Fonts tried when matching a scan: common document fonts on Windows, Mac and Office. */
export const MATCH_FONTS = ["Arial", "Calibri", "Century Gothic", "Times New Roman", "Verdana", "Tahoma", "Segoe UI", "Garamond", "Cambria", "Georgia", "Trebuchet MS", "Book Antiqua", "Courier New"];

/** Pixels per point to read scans at: about 200 dpi, less for very large pages. */
export const scanScale = (w: number, h: number) => Math.min(200 / 72, 3200 / Math.max(w, h));

async function decode(png: Uint8Array): Promise<{ img: Rgba; canvas: HTMLCanvasElement }> {
  const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { img: { w: canvas.width, h: canvas.height, data }, canvas };
}

async function crop(canvas: HTMLCanvasElement, box: Box, scale: number): Promise<Uint8Array | null> {
  const [x0, y0] = [Math.max(0, Math.floor(box[0] * scale)), Math.max(0, Math.floor(box[1] * scale))];
  const [x1, y1] = [Math.min(canvas.width, Math.ceil(box[2] * scale)), Math.min(canvas.height, Math.ceil(box[3] * scale))];
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const c = document.createElement("canvas");
  c.width = x1 - x0;
  c.height = y1 - y0;
  c.getContext("2d")!.drawImage(canvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/**
 * Width of text at 1pt in `font`, or null when the font isn't on this computer
 * (then the browser would measure a stand-in font and the sizes would be off).
 */
function fontWidths(font: string): ((text: string) => number) | null {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return null;
  const probe = "mmmmmmmmmmlli WQ@ 0123";
  const width = (f: string) => {
    ctx.font = f;
    return ctx.measureText(probe).width;
  };
  const installed = ["monospace", "serif", "sans-serif"].some((fallback) => width(`100px "${font}", ${fallback}`) !== width(`100px ${fallback}`));
  if (!installed) return null;
  return (text) => {
    ctx.font = `100px "${font}"`;
    return ctx.measureText(text).width / 100;
  };
}

export async function readScanPage(session: number, index: number, size: [number, number], engine: OcrEngine, font: string, onProgress?: (p: number) => void): Promise<XPage> {
  const [width, height] = size;
  const scale = scanScale(width, height);
  const png = await pdf.render(session, index, scale);
  const { clean, rules } = await withoutRules(png, scale);
  const blocks = await engine.read(clean, onProgress);
  const { img, canvas } = await decode(png);
  const ocr = fixBullets(tidyOcrLines(splitLinesAtRules(linesFromBlocks(blocks as TesseractBlock[], scale), rules, img.w, img.h, scale)));
  const { ink, paper } = inkPlane(img);

  // Pictures: ink that isn't a sure word or a ruled line. Words of a logo sitting right beside it join it.
  const sure = ocr.flatMap((l) => l.words.filter((w) => (w.confidence ?? 0) >= 60).map((w) => w.bbox as Box));
  const boxes = pictureAreas(img, ink, rules, scale, sure).map((b) => {
    let box = b;
    for (const l of ocr) {
      const gap = Math.max(l.bbox[0] - box[2], box[0] - l.bbox[2]);
      if (l.bbox[1] >= box[1] - 2 && l.bbox[3] <= box[3] + 2 && gap <= l.size * 0.8) box = [Math.min(box[0], l.bbox[0]), box[1], Math.max(box[2], l.bbox[2]), box[3]];
    }
    return box;
  });
  const pictures: XPicture[] = [];
  for (const b of boxes) {
    const bytes = await crop(canvas, b, scale);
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
    const measurers: Record<string, (t: string) => number> = {};
    for (const f of MATCH_FONTS) {
      const m = fontWidths(f);
      if (m) measurers[f] = m;
    }
    font = pickFont(ocr.map((l, i) => ({ text: l.text, width: l.bbox[2] - l.bbox[0], size: measured[i] })), measurers) ?? "Arial";
  }
  // When the chosen font is on this computer, a line's width pins its size down better than letter heights.
  const fit = fontWidths(font);
  const sized = fit
    ? measured.map((m, i) => {
        const l = ocr[i];
        const byWidth = (l.bbox[2] - l.bbox[0]) / fit(l.text);
        return l.text.length >= 6 && Math.abs(byWidth - m) <= m * 0.25 ? Math.round(byWidth * 2) / 2 : m;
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
  const lines: XLine[] = ocr.map((l, i) => ({
    runs: [{ text: l.text, size: sizeOf(l), spacing: spacingOf(l, sizeOf(l)), bold: usual > 0 && styles[i].weight > usual * 1.3, color: styles[i].color, font }],
    bbox: l.bbox,
    baseline: l.origin[1],
    size: sizeOf(l),
  }));
  return { width, height, lines, rules: ruleSegments(rules, img, scale, Math.round(28 * scale)), fills: tintedAreas(img, ink, paper, scale), pictures };
}

/** A page kept exactly as it looks: one picture (for signed or stamped pages). */
export async function pagePicture(session: number, index: number, size: [number, number]): Promise<XPage> {
  const scale = Math.min(200 / 72, 3200 / Math.max(size[0], size[1]));
  return { width: size[0], height: size[1], lines: [], rules: [], fills: [], pictures: [], image: await pdf.render(session, index, scale) };
}

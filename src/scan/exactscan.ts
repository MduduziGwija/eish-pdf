// Reads a scanned page for the "exact layout" Word conversion: OCR for the text,
// then the page's ruled lines, shading, pictures and the weight and colour of each line.
import { pdf } from "../core/client";
import type { Box, XPage } from "../core/exactlayout";
import type { TesseractBlock } from "../core/ocrwords";
import type { OcrEngine } from "../ocr/engine";
import type { Rgba } from "./layoutpixels";
import { withoutRules } from "./page";
import { AUTO_FONT, layoutScan } from "./scanlayout";

export { AUTO_FONT };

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
  const blocks = (await engine.read(clean, onProgress)) as TesseractBlock[];
  const { img, canvas } = await decode(png);
  const measurers: Record<string, (t: string) => number> = {};
  for (const f of new Set([...MATCH_FONTS, font])) {
    const m = f === AUTO_FONT ? null : fontWidths(f);
    if (m) measurers[f] = m;
  }
  return layoutScan({ width, height, scale, img, rules, blocks, font, measurers, crop: (box) => crop(canvas, box, scale) });
}

/** A page kept exactly as it looks: one picture (for signed or stamped pages). */
export async function pagePicture(session: number, index: number, size: [number, number]): Promise<XPage> {
  const scale = Math.min(200 / 72, 3200 / Math.max(size[0], size[1]));
  return { width: size[0], height: size[1], lines: [], rules: [], fills: [], pictures: [], image: await pdf.render(session, index, scale) };
}

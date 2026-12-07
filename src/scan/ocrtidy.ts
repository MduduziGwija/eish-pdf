// Tidies OCR lines before they are laid out in Word. Tesseract sometimes reads two
// neighbouring lines (two table rows, a label and the line below) as one, and a
// line's size guess can jump when it does; typed documents use only a few sizes.
import type { OcrLine } from "../core/ocrwords";
import type { OcrWord } from "../core/text";

/** Size of one word from its letters: capitals and tall letters rise ~0.72 of the size, small letters ~0.52. */
export function wordSize(w: OcrWord): number {
  const rise = w.baseline - w.bbox[1];
  return /[A-Z0-9bdfhklt]/.test(w.text) ? rise / 0.72 : rise / 0.52;
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
};

function lineFrom(base: OcrLine, words: OcrWord[]): OcrLine {
  const ws = [...words].sort((a, b) => a.bbox[0] - b.bbox[0]);
  const x0 = Math.min(...ws.map((w) => w.bbox[0]));
  const x1 = Math.max(...ws.map((w) => w.bbox[2]));
  return {
    ...base,
    text: ws.map((w) => w.text).join(" "),
    words: ws,
    bbox: [x0, Math.min(...ws.map((w) => w.bbox[1])), x1, Math.max(...ws.map((w) => w.bbox[3]))],
    origin: [x0, median(ws.map((w) => w.baseline))],
    size: Math.round(median(ws.map(wordSize)) * 2) / 2,
    letters: base.letters.filter((l) => (l.bbox[0] + l.bbox[2]) / 2 >= x0 && (l.bbox[0] + l.bbox[2]) / 2 <= x1),
  };
}

/** Splits lines whose words sit on clearly different baselines, and re-measures each line's size from its words. */
export function splitByBaseline(lines: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = [];
  for (const line of lines) {
    if (!line.words.length) continue;
    const size = median(line.words.map(wordSize)) || line.size;
    const ws = [...line.words].sort((a, b) => a.baseline - b.baseline);
    const groups: OcrWord[][] = [];
    for (const w of ws) {
      const g = groups[groups.length - 1];
      if (g && w.baseline - median(g.map((x) => x.baseline)) <= size * 0.45) g.push(w);
      else groups.push([w]);
    }
    for (const g of groups) out.push(lineFrom(line, g));
  }
  return out.sort((a, b) => a.origin[1] - b.origin[1] || a.bbox[0] - b.bbox[0]);
}

/**
 * Typed pages use a handful of sizes. Each line's size snaps to the nearest size
 * that several lines share (within 15%), which removes the guesswork's wobble.
 */
export function snapSizes(lines: OcrLine[]): OcrLine[] {
  const counts = new Map<number, number>();
  for (const l of lines) counts.set(l.size, (counts.get(l.size) ?? 0) + l.words.length);
  const common = [...counts.entries()].filter(([, n]) => n >= 6).map(([s]) => s);
  if (!common.length) return lines;
  // Merge common sizes that are within half a point, keeping the more used one.
  common.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  const anchors: number[] = [];
  for (const s of common) if (!anchors.some((a) => Math.abs(a - s) <= 0.6)) anchors.push(s);
  return lines.map((l) => {
    const best = anchors.reduce((b, a) => (Math.abs(a - l.size) < Math.abs(b - l.size) ? a : b), anchors[0]);
    return Math.abs(best - l.size) <= best * 0.15 ? { ...l, size: best } : l;
  });
}

export const tidyOcrLines = (lines: OcrLine[]) => snapSizes(splitByBaseline(lines));

/**
 * A line's size from its words' real letter heights (`rise`: baseline to the top of
 * the ink, points). Longer words count for more, so a stray mark or a page number
 * read into the line can't swing it.
 */
/** Extra height (points) scanned ink adds to letters. */
export const BLEED = 0.55;

export function lineSize(words: { text: string; rise: number }[]): number {
  const est = words
    .filter((w) => w.rise > 0 && /[A-Za-z0-9]/.test(w.text))
    // Printed and scanned letters bleed: about half a point taller than the font's own letters.
    .map((w) => ({ size: Math.max(0.5, w.rise - BLEED) / (/[A-Z0-9bdfhklt]/.test(w.text) ? 0.72 : 0.52), weight: w.text.length }))
    .sort((a, b) => a.size - b.size);
  const total = est.reduce((n, e) => n + e.weight, 0);
  let acc = 0;
  for (const e of est) if ((acc += e.weight) >= total / 2) return Math.round(e.size * 2) / 2;
  return 0;
}

/** Snaps sizes to the few sizes a page really uses (see snapSizes); `weights` are word counts. */
export function snapValues(sizes: number[], weights: number[]): number[] {
  const counts = new Map<number, number>();
  sizes.forEach((s, i) => counts.set(s, (counts.get(s) ?? 0) + weights[i]));
  const common = [...counts.entries()].filter(([, n]) => n >= 6).sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const anchors: number[] = [];
  for (const s of common) if (!anchors.some((a) => Math.abs(a - s) <= 0.6)) anchors.push(s);
  if (!anchors.length) return sizes;
  return sizes.map((s) => {
    const best = anchors.reduce((b, a) => (Math.abs(a - s) < Math.abs(b - s) ? a : b), anchors[0]);
    return Math.abs(best - s) <= best * 0.15 ? best : s;
  });
}

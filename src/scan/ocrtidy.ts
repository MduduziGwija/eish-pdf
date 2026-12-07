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

/**
 * Splits lines whose words sit at clearly different heights. The reader gives every
 * word of a line the line's baseline, so the split goes by where each word's ink is,
 * and each new line gets its own baseline from its words' bottoms.
 */
/** A word's baseline, from its own box: the bottom, unless it has a letter hanging below. */
const ownBaseline = (w: OcrWord) => (/[gjpqy,;()]/.test(w.text) ? w.bbox[3] - (w.bbox[3] - w.bbox[1]) * 0.2 : w.bbox[3]);

/** The reader's baseline for a word, unless it can't be right (above the middle of the word, or below it): then the word's own. */
export function saneBaseline(w: OcrWord): OcrWord {
  const h = w.bbox[3] - w.bbox[1];
  return w.baseline < w.bbox[1] + h * 0.55 || w.baseline > w.bbox[3] + h * 0.15 ? { ...w, baseline: ownBaseline(w) } : w;
}

export function splitByBaseline(lines: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = [];
  for (const raw of lines) {
    if (!raw.words.length) continue;
    const line = { ...raw, words: raw.words.map(saneBaseline) };
    const mid = (w: OcrWord) => (w.bbox[1] + w.bbox[3]) / 2;
    const height = median(line.words.map((w) => w.bbox[3] - w.bbox[1])) || line.size;
    const ws = [...line.words].sort((a, b) => mid(a) - mid(b));
    const groups: OcrWord[][] = [];
    for (const w of ws) {
      const g = groups[groups.length - 1];
      if (g && mid(w) - median(g.map(mid)) <= height * 0.6) g.push(w);
      else groups.push([w]);
    }
    if (groups.length === 1) {
      out.push(lineFrom(line, line.words));
      continue;
    }
    for (const g of groups) {
      // A word's bottom is its baseline unless it has a letter that hangs below.
      const baseline = median(g.map(ownBaseline));
      out.push(lineFrom(line, g.map((w) => ({ ...w, baseline }))));
    }
  }
  return out.sort((a, b) => a.origin[1] - b.origin[1] || a.bbox[0] - b.bbox[0]);
}

/** Takes out words that sit inside pictures (the number on a page-number dot); lines left empty go. */
export function withoutWordsIn(lines: OcrLine[], boxes: [number, number, number, number][]): OcrLine[] {
  const inside = (w: OcrWord) => {
    const x = (w.bbox[0] + w.bbox[2]) / 2;
    const y = (w.bbox[1] + w.bbox[3]) / 2;
    return boxes.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
  };
  const out: OcrLine[] = [];
  for (const l of lines) {
    const keep = l.words.filter((w) => !inside(w));
    if (keep.length === l.words.length) out.push(l);
    else if (keep.length) out.push(lineFrom(l, keep));
  }
  return out;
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

export const tidyOcrLines = (lines: OcrLine[]) => snapSizes(splitAtGaps(fixBullets(splitByBaseline(lines))));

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

/**
 * A bullet point the reader mistook for a letter ("e", "«", "o", "*"…): a lone
 * small mark at the start of a line, set apart from the text after it.
 */
export function fixBullets(lines: OcrLine[]): OcrLine[] {
  return lines.map((l) => {
    const [first, second] = l.words;
    if (!first || !second) return l;
    const size = l.size || 10;
    const w = first.bbox[2] - first.bbox[0];
    const gap = second.bbox[0] - first.bbox[2];
    if (!/^[eo«»*°©¢•·.\-–oO0]$/.test(first.text) || w > size * 0.9 || gap < size * 0.35) return l;
    const words = [{ ...first, text: "•" }, ...l.words.slice(1)];
    return { ...l, words, text: words.map((x) => x.text).join(" ") };
  });
}

/**
 * Picks the installed font whose letter widths match the scan best. For each font,
 * compares how wide each line is on the page with how wide that text is in the font
 * at the size its letter heights suggest; the font that needs the least stretching wins.
 * `widthAt1pt` maps font names to a measurer (text width at 1pt, in points).
 */
export function pickFont(samples: { text: string; width: number; size: number }[], widthAt1pt: Record<string, (text: string) => number>): string | null {
  const use = samples.filter((s) => s.text.length >= 8 && s.size > 0 && s.width > 0);
  if (use.length < 3) return null;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const [font, measure] of Object.entries(widthAt1pt)) {
    const ratios = use.map((s) => Math.abs(Math.log(s.width / (measure(s.text) * s.size)))).sort((a, b) => a - b);
    const score = ratios[ratios.length >> 1];
    if (score < bestScore) {
      bestScore = score;
      best = font;
    }
  }
  return best;
}

/**
 * A line whose size is far off from the lines just above and below it in the same
 * column (which agree with each other) was misjudged: it takes their size.
 */
export function smoothSizes(lines: { bbox: [number, number, number, number]; baseline: number; size: number }[]): number[] {
  return lines.map((l, i) => {
    const overlap = (o: (typeof lines)[number]) => Math.min(o.bbox[2], l.bbox[2]) - Math.max(o.bbox[0], l.bbox[0]) >= 0.5 * Math.min(o.bbox[2] - o.bbox[0], l.bbox[2] - l.bbox[0]);
    const near = lines.filter((o, j) => j !== i && Math.abs(o.baseline - l.baseline) <= Math.min(o.size, l.size) * 2.6 && Math.abs(o.baseline - l.baseline) > 1 && overlap(o));
    // Only trust neighbours when there are at least two of them, all agreeing.
    if (near.length < 2) return l.size;
    const sizes = near.map((o) => o.size).sort((a, b) => a - b);
    const mid = sizes[sizes.length >> 1];
    const agree = sizes.every((s) => Math.abs(s - mid) <= mid * 0.1);
    return agree && Math.abs(l.size - mid) > mid * 0.2 ? mid : l.size;
  });
}

/**
 * Splits lines at wide gaps (a footer's page number and its text, two columns read
 * as one line) and drops stray marks the reader turned into symbols ("@" for a dot):
 * those stay in the picture of the page.
 */
export function splitAtGaps(lines: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = [];
  for (const l of lines) {
    const size = l.size || 10;
    const ws = [...l.words].sort((a, b) => a.bbox[0] - b.bbox[0]);
    const groups: OcrWord[][] = [];
    for (const w of ws) {
      const g = groups[groups.length - 1];
      if (g && w.bbox[0] - g[g.length - 1].bbox[2] <= size * 1.5) g.push(w);
      else groups.push([w]);
    }
    for (const g of groups) {
      const junk = g.length === 1 && !/[A-Za-z0-9•]/.test(g[0].text);
      if (!junk) out.push(groups.length === 1 ? l : lineFrom(l, g));
    }
  }
  return out;
}

// Pixel work for the "exact layout" Word conversion of scanned pages: ruled lines,
// shaded areas, pictures (logos, signatures, stamps) and the weight and colour of
// each line of text. Works on plain RGBA arrays so it can be tested without a browser.
import type { Box, XFill, XRule } from "../core/exactlayout";

export interface Rgba {
  w: number;
  h: number;
  data: Uint8ClampedArray | Uint8Array;
}

const lum = (d: ArrayLike<number>, i: number) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
const hex = (r: number, g: number, b: number) => [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

/** How dark each pixel is compared with the paper: 0 = paper, 1 = full ink. Also returns the paper's brightness. */
export function inkPlane(img: Rgba): { ink: Float32Array; paper: number } {
  const { w, h, data } = img;
  const sample: number[] = [];
  for (let i = 0; i < w * h; i += 37) sample.push(lum(data, i));
  sample.sort((a, b) => a - b);
  const paper = sample[Math.floor(sample.length * 0.85)] ?? 255;
  const inkLum = sample[Math.floor(sample.length * 0.02)] ?? 0;
  const range = Math.max(40, paper - inkLum);
  const ink = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = Math.min(1, Math.max(0, (paper - lum(data, i)) / range));
  return { ink, paper };
}

/**
 * Turns a mask of ruled-line pixels into straight segments (points). Horizontal runs
 * at least `minRun` pixels long become horizontal rules; the same for columns.
 */
export function ruleSegments(mask: Uint8Array, img: Rgba, scale: number, minRun: number): XRule[] {
  const { w, h, data } = img;
  const out: XRule[] = [];
  const colour = (pixels: number[]) => {
    // The darkest half of the line's pixels is its ink colour.
    const l = pixels.map((i) => [lum(data, i), i]).sort((a, b) => a[0] - b[0]).slice(0, Math.max(1, Math.ceil(pixels.length / 2)));
    const avg = [0, 1, 2].map((k) => l.reduce((s, [, i]) => s + data[i * 4 + k], 0) / l.length);
    return hex(avg[0], avg[1], avg[2]);
  };
  type Run = { a: number; b: number; t0: number; t1: number; pixels: number[] };
  const collect = (horizontal: boolean) => {
    const outer = horizontal ? h : w;
    const inner = horizontal ? w : h;
    const open: Run[] = [];
    const done: Run[] = [];
    for (let o = 0; o < outer; o++) {
      const runs: [number, number][] = [];
      let s = -1;
      for (let k = 0; k <= inner; k++) {
        const on = k < inner && mask[horizontal ? o * w + k : k * w + o];
        if (on && s < 0) s = k;
        if (!on && s >= 0) {
          if (k - s >= minRun) runs.push([s, k]);
          s = -1;
        }
      }
      // Continue runs from the row above that overlap; close the others.
      const next: Run[] = [];
      for (const [a, b] of runs) {
        const prev = open.find((r) => r.t1 === o - 1 && a < r.b && b > r.a);
        const px: number[] = [];
        for (let k = a; k < b; k += 4) px.push(horizontal ? o * w + k : k * w + o);
        if (prev) {
          prev.a = Math.min(prev.a, a);
          prev.b = Math.max(prev.b, b);
          prev.t1 = o;
          prev.pixels.push(...px);
          next.push(prev);
        } else next.push({ a, b, t0: o, t1: o, pixels: px });
      }
      for (const r of open) if (!next.includes(r)) done.push(r);
      open.length = 0;
      open.push(...next);
    }
    done.push(...open);
    for (const r of done) {
      const thick = r.t1 - r.t0 + 1;
      // A "line" thicker than a few points is a filled bar, not a rule (shading finds those).
      if (thick > 6 * scale) continue;
      const mid = (r.t0 + r.t1 + 1) / 2 / scale;
      const width = Math.max(0.4, (thick - 2) / scale);
      const c = colour(r.pixels);
      if (horizontal) out.push({ x0: r.a / scale, x1: r.b / scale, y0: mid, y1: mid, width, color: c });
      else out.push({ x0: mid, x1: mid, y0: r.a / scale, y1: r.b / scale, width, color: c });
    }
  };
  collect(true);
  collect(false);
  return out;
}

/** Grid of about one cell per point, for the area work below. */
function grid(img: Rgba, scale: number) {
  const step = Math.max(1, Math.round(scale));
  return { step, gw: Math.ceil(img.w / step), gh: Math.ceil(img.h / step) };
}

/** Bounding box of grid cells, in grid units [x0, x1, y0, y1) (no spreading: components can be huge). */
function extent(comp: number[], gw: number): [number, number, number, number] {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const j of comp) {
    const x = j % gw;
    const y = (j - x) / gw;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, x1 + 1, y0, y1 + 1];
}

function components(mask: Uint8Array, gw: number, gh: number): number[][] {
  const seen = new Uint8Array(gw * gh);
  const out: number[][] = [];
  for (let i = 0; i < gw * gh; i++) {
    if (!mask[i] || seen[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      comp.push(j);
      const x = j % gw;
      const y = (j - x) / gw;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const k = ny * gw + nx;
        if (mask[k] && !seen[k]) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    out.push(comp);
  }
  return out;
}

/**
 * Shaded areas: paper that is clearly tinted (grey or coloured) but isn't ink,
 * in roughly rectangular patches. Returned in points with their median colour.
 */
export function tintedAreas(img: Rgba, ink: Float32Array, paper: number, scale: number): XFill[] {
  const { w, data } = img;
  const { step, gw, gh } = grid(img, scale);
  const tint = new Uint8Array(gw * gh);
  const solid = new Uint8Array(gw * gh); // tint or ink: what a shaded box is made of
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let t = 0;
      let k = 0;
      let n = 0;
      for (let y = gy * step; y < Math.min(img.h, (gy + 1) * step); y++) {
        for (let x = gx * step; x < Math.min(w, (gx + 1) * step); x++) {
          const i = y * w + x;
          n++;
          if (ink[i] > 0.45) {
            k++;
            continue;
          }
          const sat = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) - Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
          if (paper - lum(data, i) > 14 || sat > 22) t++;
        }
      }
      tint[gy * gw + gx] = t >= n * 0.6 ? 1 : 0;
      solid[gy * gw + gx] = t + k >= n * 0.6 ? 1 : 0;
    }
  }
  const out: XFill[] = [];
  for (const comp of components(tint, gw, gh)) {
    if (comp.length < 40) continue;
    const [x0, x1, y0, y1] = extent(comp, gw);
    if (x1 - x0 < 4 || y1 - y0 < 2) continue;
    let filled = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) filled += solid[y * gw + x];
    if (filled < (x1 - x0) * (y1 - y0) * 0.85) continue;
    // Median colour of the tinted pixels (sampled).
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (let c = 0; c < comp.length; c += Math.max(1, Math.floor(comp.length / 400))) {
      const j = comp[c];
      const i = Math.min(img.h - 1, Math.floor(j / gw) * step + (step >> 1)) * w + Math.min(w - 1, (j % gw) * step + (step >> 1));
      if (ink[i] > 0.45) continue;
      rs.push(data[i * 4]);
      gs.push(data[i * 4 + 1]);
      bs.push(data[i * 4 + 2]);
    }
    const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1] ?? 255;
    out.push({ box: [(x0 * step) / scale, (y0 * step) / scale, (x1 * step) / scale, (y1 * step) / scale], color: hex(med(rs), med(gs), med(bs)) });
  }
  return out;
}

/**
 * Ink that isn't text and isn't a ruled line: logos, signatures, stamps, drawings.
 * `wordBoxes` (points) are the words the reader was sure of. Returns boxes in points.
 */
export function pictureAreas(img: Rgba, ink: Float32Array, rules: Uint8Array, scale: number, wordBoxes: Box[]): Box[] {
  const { w } = img;
  const { step, gw, gh } = grid(img, scale);
  const left = new Uint8Array(gw * gh);
  for (let i = 0; i < ink.length; i++) {
    if (ink[i] < 0.5 || rules[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    left[Math.floor(y / step) * gw + Math.floor(x / step)] = 1;
  }
  // Clear the words (with a point of margin).
  for (const [x0, y0, x1, y1] of wordBoxes) {
    for (let gy = Math.max(0, Math.floor(((y0 - 1) * scale) / step)); gy < Math.min(gh, Math.ceil(((y1 + 1) * scale) / step)); gy++) {
      for (let gx = Math.max(0, Math.floor(((x0 - 1) * scale) / step)); gx < Math.min(gw, Math.ceil(((x1 + 1) * scale) / step)); gx++) left[gy * gw + gx] = 0;
    }
  }
  // Join pieces a couple of points apart (the strokes of one signature).
  const joined = new Uint8Array(gw * gh);
  const r = 2;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      if (!left[gy * gw + gx]) continue;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx;
        const y = gy + dy;
        if (x >= 0 && y >= 0 && x < gw && y < gh) joined[y * gw + x] = 1;
      }
    }
  }
  const pageArea = gw * gh;
  const out: Box[] = [];
  for (const comp of components(joined, gw, gh)) {
    const [x0, x1, y0, y1] = extent(comp, gw);
    const bw = x1 - x0;
    const bh = y1 - y0;
    // Specks, and dark scanner edges along the side of the page, aren't pictures.
    if (bw < 8 || bh < 8 || bw * bh < 120) continue;
    if (bw * bh > pageArea * 0.3) continue;
    if (x0 <= 1 || y0 <= 1 || x1 >= gw - 1 || y1 >= gh - 1) continue;
    out.push([(x0 * step) / scale + r, (y0 * step) / scale + r, (x1 * step) / scale - r, (y1 * step) / scale - r]);
  }
  return out;
}

/** Ink weight (share of the box that is ink) and ink colour of a line of text. */
export function inkStyle(img: Rgba, ink: Float32Array, box: Box, scale: number): { weight: number; color: string } {
  const { w, data } = img;
  const [x0, y0, x1, y1] = [Math.max(0, Math.floor(box[0] * scale)), Math.max(0, Math.floor(box[1] * scale)), Math.min(w, Math.ceil(box[2] * scale)), Math.min(img.h, Math.ceil(box[3] * scale))];
  let sum = 0;
  let n = 0;
  const rgb = [0, 0, 0];
  let m = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      n++;
      sum += ink[i];
      if (ink[i] > 0.6) {
        rgb[0] += data[i * 4];
        rgb[1] += data[i * 4 + 1];
        rgb[2] += data[i * 4 + 2];
        m++;
      }
    }
  }
  if (!m) return { weight: 0, color: "000000" };
  const [r, g, b] = rgb.map((v) => v / m);
  // Grey-ish ink is printed black; coloured ink (blue headings, footers) keeps its colour, a little darker than the scan shows.
  const colourful = Math.max(r, g, b) - Math.min(r, g, b) > 45;
  return { weight: n ? sum / n : 0, color: colourful ? hex(r * 0.85, g * 0.85, b * 0.85) : "000000" };
}

/** The part of a box (points) that actually has ink in it: trims empty rows and columns around text. */
export function tightBox(img: Rgba, ink: Float32Array, box: Box, scale: number): Box {
  const { w } = img;
  const [x0, y0, x1, y1] = [Math.max(0, Math.floor(box[0] * scale)), Math.max(0, Math.floor(box[1] * scale)), Math.min(w, Math.ceil(box[2] * scale)), Math.min(img.h, Math.ceil(box[3] * scale))];
  const need = Math.max(1, Math.round((x1 - x0) * 0.004));
  const rowHas = (y: number) => {
    let n = 0;
    for (let x = x0; x < x1; x++) if (ink[y * w + x] > 0.5 && ++n >= need) return true;
    return false;
  };
  let top = y0;
  let bottom = y1 - 1;
  while (top < bottom && !rowHas(top)) top++;
  while (bottom > top && !rowHas(bottom)) bottom--;
  return [box[0], top / scale, box[2], (bottom + 1) / scale];
}

/**
 * Bullet dots: small, round, solid blobs of ink that aren't part of a word or a ruled
 * line (the reader often skips them). Boxes in points.
 */
export function dotAreas(img: Rgba, ink: Float32Array, rules: Uint8Array, scale: number, wordBoxes: Box[]): Box[] {
  const { w } = img;
  const { step, gw, gh } = grid(img, scale);
  const solid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let n = 0;
      let k = 0;
      for (let y = gy * step; y < Math.min(img.h, (gy + 1) * step); y++) {
        for (let x = gx * step; x < Math.min(w, (gx + 1) * step); x++) {
          n++;
          if (ink[y * w + x] > 0.5 && !rules[y * w + x]) k++;
        }
      }
      solid[gy * gw + gx] = k >= n * 0.5 ? 1 : 0;
    }
  }
  const out: Box[] = [];
  for (const comp of components(solid, gw, gh)) {
    const [x0, x1, y0, y1] = extent(comp, gw);
    const bw = ((x1 - x0) * step) / scale;
    const bh = ((y1 - y0) * step) / scale;
    // About 2–6pt across, as wide as tall, and mostly filled in.
    if (bw < 1.5 || bh < 1.5 || bw > 6 || bh > 6 || Math.abs(bw - bh) > 1.6) continue;
    if (comp.length < (x1 - x0) * (y1 - y0) * 0.55) continue;
    const box: Box = [(x0 * step) / scale, (y0 * step) / scale, (x1 * step) / scale, (y1 * step) / scale];
    const cx = (box[0] + box[2]) / 2;
    const cy = (box[1] + box[3]) / 2;
    if (wordBoxes.some((b) => cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3])) continue;
    out.push(box);
  }
  return out;
}

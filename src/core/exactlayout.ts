// "Exact layout" for PDF → Word: works out where everything on a page sits so the
// Word file can put it back in the same place. Pure geometry (no MuPDF, no DOM),
// shared by real-text PDFs and scans. All measurements are in points, page space
// (origin top-left, y down).

export type Box = [number, number, number, number];

export interface XRun {
  text: string;
  /** Points. */
  size: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** "rrggbb" */
  color?: string;
  font?: string;
  /** Extra space between letters, points (negative squeezes), so a line is as wide as it was. */
  spacing?: number;
}

/** A line of text (or one piece of a line, when it has big gaps like table columns). */
export interface XLine {
  runs: XRun[];
  bbox: Box;
  /** y of the baseline. */
  baseline: number;
  /** Main font size, points. */
  size: number;
}

/** A straight horizontal or vertical line (table border, underline, rule). */
export interface XRule {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Thickness, points. */
  width: number;
  color: string;
}

/** A filled rectangle (cell shading, coloured bar). */
export interface XFill {
  box: Box;
  color: string;
}

/** A picture placed on the page (logo, photo, signature, or any drawing we can't rebuild). */
export interface XPicture {
  box: Box;
  png: Uint8Array;
}

export interface XPage {
  width: number;
  height: number;
  lines: XLine[];
  rules: XRule[];
  fills: XFill[];
  pictures: XPicture[];
  /** Set to keep the whole page as one picture (for example a signed page). */
  image?: Uint8Array;
}

// --- Rules -------------------------------------------------------------------

export interface HSeg {
  y: number;
  x0: number;
  x1: number;
  width: number;
  color: string;
}
export interface VSeg {
  x: number;
  y0: number;
  y1: number;
  width: number;
  color: string;
}

/** Thin filled rectangles are how many PDFs (Word exports especially) draw borders. */
export function fillsToRules(fills: XFill[], maxThickness = 2.5): { rules: XRule[]; fills: XFill[] } {
  const rules: XRule[] = [];
  const rest: XFill[] = [];
  for (const f of fills) {
    const [x0, y0, x1, y1] = f.box;
    const w = x1 - x0;
    const h = y1 - y0;
    if (h <= maxThickness && w > h * 3) rules.push({ x0, y0: (y0 + y1) / 2, x1, y1: (y0 + y1) / 2, width: Math.max(0.25, h), color: f.color });
    else if (w <= maxThickness && h > w * 3) rules.push({ x0: (x0 + x1) / 2, y0, x1: (x0 + x1) / 2, y1, width: Math.max(0.25, w), color: f.color });
    else rest.push(f);
  }
  return { rules, fills: rest };
}

/** Splits rules into horizontal and vertical segments and joins pieces of the same line. */
export function segments(rules: XRule[], tol = 1.5): { h: HSeg[]; v: VSeg[] } {
  const h: HSeg[] = [];
  const v: VSeg[] = [];
  for (const r of rules) {
    const dx = Math.abs(r.x1 - r.x0);
    const dy = Math.abs(r.y1 - r.y0);
    if (dx >= dy && dy <= tol * 2) h.push({ y: (r.y0 + r.y1) / 2, x0: Math.min(r.x0, r.x1), x1: Math.max(r.x0, r.x1), width: r.width, color: r.color });
    else if (dy > dx && dx <= tol * 2) v.push({ x: (r.x0 + r.x1) / 2, y0: Math.min(r.y0, r.y1), y1: Math.max(r.y0, r.y1), width: r.width, color: r.color });
  }
  const mergeH = (list: HSeg[]): HSeg[] => {
    list.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const out: HSeg[] = [];
    for (const s of list) {
      const m = out.find((o) => Math.abs(o.y - s.y) <= tol && s.x0 <= o.x1 + 3 && s.x1 >= o.x0 - 3);
      if (m) {
        m.x0 = Math.min(m.x0, s.x0);
        m.x1 = Math.max(m.x1, s.x1);
        m.width = Math.max(m.width, s.width);
      } else out.push({ ...s });
    }
    return out;
  };
  const mergeV = (list: VSeg[]): VSeg[] => {
    list.sort((a, b) => a.x - b.x || a.y0 - b.y0);
    const out: VSeg[] = [];
    for (const s of list) {
      const m = out.find((o) => Math.abs(o.x - s.x) <= tol && s.y0 <= o.y1 + 3 && s.y1 >= o.y0 - 3);
      if (m) {
        m.y0 = Math.min(m.y0, s.y0);
        m.y1 = Math.max(m.y1, s.y1);
        m.width = Math.max(m.width, s.width);
      } else out.push({ ...s });
    }
    return out;
  };
  // Merging can make new overlaps, so go round twice.
  return { h: mergeH(mergeH(h)), v: mergeV(mergeV(v)) };
}

// --- Tables ------------------------------------------------------------------

export interface Edge {
  width: number;
  color: string;
}

export interface Cell {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  top: Edge | null;
  bottom: Edge | null;
  left: Edge | null;
  right: Edge | null;
  fill?: string;
  lines: XLine[];
}

export interface Table {
  /** Column edges (x) and row edges (y), points. */
  xs: number[];
  ys: number[];
  cells: Cell[];
  box: Box;
}

function cluster(values: number[], tol: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

const touches = (h: HSeg, v: VSeg, tol: number) => v.x >= h.x0 - tol && v.x <= h.x1 + tol && h.y >= v.y0 - tol && h.y <= v.y1 + tol;

/**
 * Finds tables: groups of horizontal and vertical lines that meet. Returns the
 * tables (with merged cells and the borders each cell really has) and the lines
 * that aren't part of any table (underlines, signature lines, rules).
 */
export function findTables(h: HSeg[], v: VSeg[], tol = 3): { tables: Table[]; loose: { h: HSeg[]; v: VSeg[] } } {
  // Union-find over all segments; h indices first, then v.
  const parent = [...Array(h.length + v.length).keys()];
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < h.length; i++) for (let j = 0; j < v.length; j++) if (touches(h[i], v[j], tol)) parent[find(i)] = find(h.length + j);
  const groups = new Map<number, { h: HSeg[]; v: VSeg[] }>();
  h.forEach((s, i) => {
    const k = find(i);
    if (!groups.has(k)) groups.set(k, { h: [], v: [] });
    groups.get(k)!.h.push(s);
  });
  v.forEach((s, j) => {
    const k = find(h.length + j);
    if (!groups.has(k)) groups.set(k, { h: [], v: [] });
    groups.get(k)!.v.push(s);
  });
  const tables: Table[] = [];
  const loose = { h: [] as HSeg[], v: [] as VSeg[] };
  for (const g of groups.values()) {
    const t = g.h.length >= 2 && g.v.length >= 2 ? buildTable(g.h, g.v, tol) : null;
    if (t) tables.push(t);
    else {
      loose.h.push(...g.h);
      loose.v.push(...g.v);
    }
  }
  return { tables: tables.sort((a, b) => a.box[1] - b.box[1]), loose };
}

function buildTable(h: HSeg[], v: VSeg[], tol: number): Table | null {
  const xs = cluster([...v.map((s) => s.x), ...h.map((s) => s.x0), ...h.map((s) => s.x1)], tol);
  const ys = cluster([...h.map((s) => s.y), ...v.map((s) => s.y0), ...v.map((s) => s.y1)], tol);
  // Drop slivers (a line end a hair past a corner).
  const keep = (list: number[]) => list.filter((x, i) => i === 0 || x - list[i - 1] > 2.5);
  const X = keep(xs);
  const Y = keep(ys);
  const nr = Y.length - 1;
  const nc = X.length - 1;
  if (nr < 1 || nc < 1) return null;
  // Is there a line along the edge between grid points?
  const hEdge = (y: number, xa: number, xb: number): Edge | null => {
    let covered = 0;
    let best: HSeg | null = null;
    for (const s of h) {
      if (Math.abs(s.y - y) > tol) continue;
      const o = Math.min(s.x1, xb) - Math.max(s.x0, xa);
      if (o > 0) {
        covered += o;
        best = best && best.width >= s.width ? best : s;
      }
    }
    return best && covered >= (xb - xa) * 0.6 ? { width: best.width, color: best.color } : null;
  };
  const vEdge = (x: number, ya: number, yb: number): Edge | null => {
    let covered = 0;
    let best: VSeg | null = null;
    for (const s of v) {
      if (Math.abs(s.x - x) > tol) continue;
      const o = Math.min(s.y1, yb) - Math.max(s.y0, ya);
      if (o > 0) {
        covered += o;
        best = best && best.width >= s.width ? best : s;
      }
    }
    return best && covered >= (yb - ya) * 0.6 ? { width: best.width, color: best.color } : null;
  };
  // Flood-fill grid units that aren't separated by a line into cells.
  const owner = new Int32Array(nr * nc).fill(-1);
  const cells: Cell[] = [];
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      if (owner[r * nc + c] >= 0) continue;
      const id = cells.length;
      const stack = [[r, c]];
      owner[r * nc + c] = id;
      let [r0, c0, r1, c1] = [r, c, r, c];
      const members: number[][] = [];
      while (stack.length) {
        const [rr, cc] = stack.pop()!;
        members.push([rr, cc]);
        r0 = Math.min(r0, rr);
        r1 = Math.max(r1, rr);
        c0 = Math.min(c0, cc);
        c1 = Math.max(c1, cc);
        const nb: [number, number, boolean][] = [
          [rr, cc + 1, cc + 1 < nc && !vEdge(X[cc + 1], Y[rr], Y[rr + 1])],
          [rr, cc - 1, cc - 1 >= 0 && !vEdge(X[cc], Y[rr], Y[rr + 1])],
          [rr + 1, cc, rr + 1 < nr && !hEdge(Y[rr + 1], X[cc], X[cc + 1])],
          [rr - 1, cc, rr - 1 >= 0 && !hEdge(Y[rr], X[cc], X[cc + 1])],
        ];
        for (const [a, b, open] of nb) {
          if (open && owner[a * nc + b] < 0) {
            owner[a * nc + b] = id;
            stack.push([a, b]);
          }
        }
      }
      if (members.length !== (r1 - r0 + 1) * (c1 - c0 + 1)) {
        // Not a rectangle (a missing line inside the table): fall back to one cell per grid unit.
        for (const [rr, cc] of members) owner[rr * nc + cc] = -2;
        cells.push({ r0: -1, c0: -1, r1: -1, c1: -1, top: null, bottom: null, left: null, right: null, lines: [] });
        for (const [rr, cc] of members) {
          owner[rr * nc + cc] = cells.length;
          cells.push(edgesFor(rr, cc, rr, cc));
        }
        continue;
      }
      cells.push(edgesFor(r0, c0, r1, c1));
    }
  }
  function edgesFor(r0: number, c0: number, r1: number, c1: number): Cell {
    return {
      r0, c0, r1, c1,
      top: hEdge(Y[r0], X[c0], X[c1 + 1]),
      bottom: hEdge(Y[r1 + 1], X[c0], X[c1 + 1]),
      left: vEdge(X[c0], Y[r0], Y[r1 + 1]),
      right: vEdge(X[c1 + 1], Y[r0], Y[r1 + 1]),
      lines: [],
    };
  }
  const real = cells.filter((c) => c.r0 >= 0);
  // A "table" with a single cell and no inner lines is just a box: still fine as a 1×1 table.
  return { xs: X, ys: Y, cells: real, box: [X[0], Y[0], X[X.length - 1], Y[Y.length - 1]] };
}

export const cellBox = (t: Table, c: Cell): Box => [t.xs[c.c0], t.ys[c.r0], t.xs[c.c1 + 1], t.ys[c.r1 + 1]];

const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const overlapArea = (a: Box, b: Box) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const centre = (b: Box): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const inside = (p: [number, number], b: Box, pad = 0) => p[0] >= b[0] - pad && p[0] <= b[2] + pad && p[1] >= b[1] - pad && p[1] <= b[3] + pad;

/** Puts text lines into the table cells they sit in, and shading into cells it covers. Returns the lines left over. */
export function fillTables(tables: Table[], lines: XLine[], fills: XFill[]): { lines: XLine[]; fills: XFill[] } {
  const restLines: XLine[] = [];
  for (const line of lines) {
    const p = centre(line.bbox);
    let placed = false;
    for (const t of tables) {
      if (!inside(p, t.box)) continue;
      const cell = t.cells.find((c) => inside(p, cellBox(t, c)));
      if (cell) {
        cell.lines.push(line);
        placed = true;
        break;
      }
    }
    if (!placed) restLines.push(line);
  }
  const used = new Set<XFill>();
  for (const t of tables) {
    for (const c of t.cells) {
      const b = cellBox(t, c);
      const cover = fills.filter((f) => overlapArea(f.box, b) >= area(b) * 0.6);
      if (cover.length) {
        // The smallest fill that covers the cell is the cell's own shading.
        const f = cover.sort((x, y) => area(x.box) - area(y.box))[0];
        c.fill = f.color;
        used.add(f);
      }
    }
  }
  // Fills that only shade cells are now part of the table. Ones that reach outside every table stay as pictures.
  const restFills = fills.filter((f) => !used.has(f) || !tables.some((t) => overlapArea(f.box, t.box) >= area(f.box) * 0.9));
  return { lines: restLines, fills: restFills };
}

// --- Text rows and paragraphs -------------------------------------------------

export interface Row {
  items: XLine[];
  baseline: number;
  size: number;
  x0: number;
  x1: number;
}

/** Groups lines that share a baseline (label and value, columns) into rows, top to bottom. */
export function rows(lines: XLine[]): Row[] {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline || a.bbox[0] - b.bbox[0]);
  const out: Row[] = [];
  for (const l of sorted) {
    const r = out[out.length - 1];
    if (r && Math.abs(l.baseline - r.baseline) <= Math.max(1.2, 0.3 * Math.min(r.size, l.size))) {
      r.items.push(l);
      r.size = Math.max(r.size, l.size);
      r.x0 = Math.min(r.x0, l.bbox[0]);
      r.x1 = Math.max(r.x1, l.bbox[2]);
    } else out.push({ items: [l], baseline: l.baseline, size: l.size, x0: l.bbox[0], x1: l.bbox[2] });
  }
  for (const r of out) {
    r.items.sort((a, b) => a.bbox[0] - b.bbox[0]);
    // The row's size is its main text's, not a bullet's or a stray mark's.
    const chars = (l: XLine) => l.runs.reduce((n, x) => n + x.text.trim().length, 0);
    const main = r.items.reduce((m, l) => (chars(l) > chars(m) ? l : m), r.items[0]);
    if (chars(main) >= 3) r.size = main.size;
  }
  return out;
}

export interface Para {
  rows: Row[];
  /** Exact line height, points. */
  lineHeight: number;
  align: "left" | "center" | "right" | "both";
}

/** Height of one line of a paragraph when we have only one line to go by. */
export const singleLineHeight = (size: number) => Math.round(size * 1.22 * 20) / 20;

const sameStyle = (a: XLine, b: XLine) => Math.abs(a.size - b.size) <= Math.max(0.6, a.size * 0.08);

/**
 * Joins rows that are lines of one wrapped paragraph: same left edge, same size,
 * even spacing, and the line above runs (nearly) to the right edge. Wrapped lines
 * keep their original breaks in Word, so every word stays where it was.
 */
export function paragraphs(rowList: Row[], left: number, right: number): Para[] {
  const out: Para[] = [];
  const width = right - left;
  for (const r of rowList) {
    const p = out[out.length - 1];
    const prev = p?.rows[p.rows.length - 1];
    let join = false;
    if (p && prev && r.items.length === 1 && prev.items.length === 1 && p.align !== "center" && p.align !== "right") {
      const a = prev.items[0];
      const b = r.items[0];
      const pitch = r.baseline - prev.baseline;
      const firstPitch = p.rows.length > 1 ? p.rows[1].baseline - p.rows[0].baseline : pitch;
      join =
        sameStyle(a, b) &&
        Math.abs(a.bbox[0] - b.bbox[0]) <= Math.max(2, a.size * 0.25) &&
        pitch >= a.size * 0.95 &&
        pitch <= a.size * 1.9 &&
        Math.abs(pitch - firstPitch) <= Math.max(1, firstPitch * 0.12) &&
        a.bbox[2] >= right - Math.max(width * 0.22, a.size * 6);
    }
    if (join) {
      p!.rows.push(r);
      continue;
    }
    out.push({ rows: [r], lineHeight: singleLineHeight(r.size), align: alignOf(r, left, right) });
  }
  for (const p of out) {
    if (p.rows.length < 2) continue;
    const pitches = p.rows.slice(1).map((r, i) => r.baseline - p.rows[i].baseline);
    p.lineHeight = Math.round((pitches.reduce((a, b) => a + b, 0) / pitches.length) * 20) / 20;
    const rights = p.rows.slice(0, -1).map((r) => r.x1);
    const max = Math.max(...rights);
    p.align = p.rows.length >= 2 && rights.every((x) => max - x <= Math.max(2, p.rows[0].size * 0.3)) && max >= right - p.rows[0].size * 3 ? "both" : "left";
  }
  // A line can't be taller than the room to the next one, or it pushes everything below it down.
  for (let i = 0; i + 1 < out.length; i++) {
    const p = out[i];
    const last = p.rows[p.rows.length - 1];
    const gap = out[i + 1].rows[0].baseline - last.baseline;
    const size = p.rows[0].size;
    if (p.rows.length === 1 && gap > 0 && p.lineHeight > gap && gap >= size * 0.95) p.lineHeight = Math.round(gap * 20) / 20;
  }
  return out;
}

function alignOf(r: Row, left: number, right: number): Para["align"] {
  if (r.items.length !== 1) return "left";
  const gapL = r.x0 - left;
  const gapR = right - r.x1;
  if (gapL > r.size * 1.5 && Math.abs(gapL - gapR) <= Math.max(3, r.size * 0.4)) return "center";
  if (gapR <= Math.max(3, r.size * 0.4) && gapL > (right - left) * 0.3) return "right";
  return "left";
}

// --- Pictures that swallow text --------------------------------------------------

/** Text that sits on a picture is part of the picture (a number on a coloured dot, words in a logo). */
export function dropCoveredLines(lines: XLine[], pictures: XPicture[]): XLine[] {
  return lines.filter((l) => !pictures.some((p) => overlapArea(l.bbox, p.box) >= area(l.bbox) * 0.6));
}

/** Everything the Word writer needs for one page. */
export interface PagePlan {
  width: number;
  height: number;
  image?: Uint8Array;
  tables: Table[];
  /** Text outside tables, grouped into rows (paragraphs are made per area later). */
  lines: XLine[];
  /** Coloured areas and lines drawn as pictures behind the text. */
  decor: XFill[];
  pictures: XPicture[];
}

/** Turns a read page into a plan: tables found, text placed in cells, the rest drawn as it was. */
export function planPage(page: XPage): PagePlan {
  if (page.image) return { width: page.width, height: page.height, image: page.image, tables: [], lines: [], decor: [], pictures: [] };
  const white = (c: string) => parseInt(c.slice(0, 2), 16) > 245 && parseInt(c.slice(2, 4), 16) > 245 && parseInt(c.slice(4, 6), 16) > 245;
  const thin = fillsToRules(page.fills.filter((f) => !white(f.color)));
  const { h, v } = segments([...page.rules, ...thin.rules]);
  const found = findTables(h, v);
  const loose = found.loose;
  // A box drawn inside another table's cell (a signature box) can't be a Word table there: draw its lines instead.
  const contains = (o: Box, i: Box) => i[0] >= o[0] - 1 && i[1] >= o[1] - 1 && i[2] <= o[2] + 1 && i[3] <= o[3] + 1;
  const tables = found.tables.filter((t) => !found.tables.some((o) => o !== t && contains(o.box, t.box)));
  for (const t of found.tables) {
    if (tables.includes(t)) continue;
    for (const c of t.cells) {
      const [x0, y0, x1, y1] = cellBox(t, c);
      if (c.top) loose.h.push({ y: y0, x0, x1, width: c.top.width, color: c.top.color });
      if (c.bottom) loose.h.push({ y: y1, x0, x1, width: c.bottom.width, color: c.bottom.color });
      if (c.left) loose.v.push({ x: x0, y0, y1, width: c.left.width, color: c.left.color });
      if (c.right) loose.v.push({ x: x1, y0, y1, width: c.right.width, color: c.right.color });
    }
  }
  // A page-sized fill is the paper colour: ignore it.
  const fills = thin.fills.filter((f) => area(f.box) < page.width * page.height * 0.8);
  const lines = dropCoveredLines(page.lines, page.pictures);
  const placed = fillTables(tables, lines, fills);
  // A rule just under a line of text is that text's underline.
  const underlines = new Set<HSeg>();
  for (const s of loose.h) {
    for (const l of [...placed.lines, ...tables.flatMap((t) => t.cells.flatMap((c) => c.lines))]) {
      const w = l.bbox[2] - l.bbox[0];
      if (s.y >= l.baseline - 0.5 && s.y <= l.baseline + 0.35 * l.size && s.x0 >= l.bbox[0] - 3 && s.x1 <= l.bbox[2] + 3 && s.x1 - s.x0 >= w * 0.5) {
        for (const r of l.runs) r.underline = true;
        underlines.add(s);
      }
    }
  }
  loose.h = loose.h.filter((s) => !underlines.has(s));
  const decor: XFill[] = [
    ...placed.fills,
    ...loose.h.map((s) => ({ box: [s.x0, s.y - s.width / 2, s.x1, s.y + s.width / 2] as Box, color: s.color })),
    ...loose.v.map((s) => ({ box: [s.x - s.width / 2, s.y0, s.x + s.width / 2, s.y1] as Box, color: s.color })),
  ];
  return { width: page.width, height: page.height, tables, lines: placed.lines, decor, pictures: page.pictures };
}

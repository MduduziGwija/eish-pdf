// Writes an "exact layout" Word file: one Word page per PDF page, every line of
// text at the height and indent it had, tables rebuilt from their ruled lines
// (merged cells, the borders each cell really has, shading, row heights), and
// coloured bars, rules and pictures placed where they were.
// Plain XML zipped with fflate, like docx.ts.
import { strToU8, zipSync, zlibSync } from "fflate";
import { cellBox, paragraphs, planPage, rows, singleLineHeight, type Box, type Cell, type PagePlan, type Para, type Table, type XPage, type XRun } from "./exactlayout";

export interface ExactOptions {
  title?: string;
  /** Font for text that has none (scanned pages). */
  defaultFont?: string;
}

const TW = 20; // twips per point
const EMU = 12700; // EMU per point
/** How far below the baseline Word keeps the bottom of an exact-height line, as a share of the font size. */
const DESCENT = 0.22;
/** Thinnest exact line Word accepts as "nothing" (1pt). */
const HAIR = 20;

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
const tw = (pt: number) => Math.round(pt * TW);
const emu = (pt: number) => Math.round(pt * EMU);

// --- Tiny PNG for solid colour areas -----------------------------------------------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = strToU8(type);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(t, 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32([t, data]));
  return out;
}
/** A 1×1 PNG of one colour ("rrggbb"), stretched to fill an area in Word. */
export function solidPng(hex: string): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, 1);
  dv.setUint32(4, 1);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array([0, parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw)), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// --- XML pieces ----------------------------------------------------------------

class Media {
  files: Record<string, Uint8Array> = {};
  rels: string[] = [];
  private n = 0;
  private solid = new Map<string, string>();
  shapes = 0;
  add(png: Uint8Array): string {
    this.n++;
    const rel = `rIdImg${this.n}`;
    this.files[`word/media/image${this.n}.png`] = png;
    this.rels.push(`<Relationship Id="${rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${this.n}.png"/>`);
    return rel;
  }
  colour(hex: string): string {
    if (!this.solid.has(hex)) this.solid.set(hex, this.add(solidPng(hex)));
    return this.solid.get(hex)!;
  }
}

/** A picture anchored to the page at an exact spot (doesn't move any text). */
function anchorXml(media: Media, rel: string, box: Box, behind: boolean): string {
  const id = ++media.shapes;
  const cx = Math.max(1, emu(box[2] - box[0]));
  const cy = Math.max(1, emu(box[3] - box[1]));
  return (
    `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${behind ? id : 100000 + id}" behindDoc="${behind ? 1 : 0}" locked="1" layoutInCell="0" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(box[0])}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="page"><wp:posOffset>${emu(box[1])}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  );
}

function runXml(r: XRun, font: string, prefix = ""): string {
  const f = esc(r.font || font);
  const props =
    `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>` +
    (r.bold ? "<w:b/><w:bCs/>" : "") +
    (r.italic ? "<w:i/><w:iCs/>" : "") +
    (r.underline ? `<w:u w:val="single"/>` : "") +
    (r.color && r.color !== "000000" ? `<w:color w:val="${r.color}"/>` : "") +
    (r.spacing ? `<w:spacing w:val="${Math.round(r.spacing * TW)}"/>` : "") +
    `<w:sz w:val="${Math.max(2, Math.round(r.size * 2))}"/><w:szCs w:val="${Math.max(2, Math.round(r.size * 2))}"/>`;
  return `<w:r><w:rPr>${props}</w:rPr>${prefix}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`;
}

interface POpts {
  before?: number; // twips
  line: number; // twips, exact
  left?: number; // twips
  right?: number; // twips
  align?: Para["align"];
  tabs?: number[]; // twips from the indent's base
  pageBreak?: boolean;
  frame?: { x: number; y: number; w: number; h: number }; // twips, page-relative
  sect?: string;
  size?: number; // points, for the paragraph mark
}

function pXml(content: string, o: POpts): string {
  const ppr =
    (o.pageBreak ? "<w:pageBreakBefore/>" : "") +
    (o.frame ? `<w:framePr w:w="${o.frame.w}" w:h="${o.frame.h}" w:hRule="exact" w:wrap="through" w:hAnchor="page" w:vAnchor="page" w:x="${o.frame.x}" w:y="${o.frame.y}"/>` : "") +
    `<w:widowControl w:val="0"/>` +
    (o.tabs?.length ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join("")}</w:tabs>` : "") +
    `<w:snapToGrid w:val="0"/>` +
    `<w:spacing w:before="${Math.max(0, Math.round(o.before ?? 0))}" w:after="0" w:line="${Math.max(HAIR, Math.round(o.line))}" w:lineRule="exact"/>` +
    `<w:ind w:left="${Math.round(o.left ?? 0)}" w:right="${Math.round(o.right ?? 0)}"/>` +
    (o.align && o.align !== "left" ? `<w:jc w:val="${o.align}"/>` : "") +
    `<w:rPr><w:sz w:val="${Math.max(2, Math.round((o.size ?? 1) * 2))}"/></w:rPr>` +
    (o.sect ?? "");
  return `<w:p><w:pPr>${ppr}</w:pPr>${content}</w:p>`;
}

/** Text of a paragraph: its rows joined by line breaks, items on a row joined by tabs. */
function paraContent(p: Para, font: string): string {
  return p.rows
    .map((r, ri) =>
      r.items
        .map((item, ii) => item.runs.map((run, k) => runXml(run, font, k === 0 && (ii > 0 || ri > 0) ? (ii > 0 ? "<w:tab/>" : "<w:br/>") : "")).join(""))
        .join(""),
    )
    .join("");
}

/**
 * A one-line paragraph whose line box would start above `cursor` (the top of its cell,
 * or the line before) gets a shorter box, just tall enough for its letters, so its
 * baseline still lands where it was instead of everything below being pushed down.
 */
function fitBelow(p: Para, cursor: number): boolean {
  if (p.rows.length !== 1 || paraTop(p) >= cursor) return false;
  const size = p.rows[0].size;
  const room = p.rows[0].baseline + DESCENT * size - cursor;
  const lh = Math.max(size * 1.0, Math.round(room * 20) / 20);
  if (lh >= p.lineHeight) return false;
  p.lineHeight = lh;
  return true;
}

/** Where a paragraph's first line must start (points) so its baseline lands where it was. */
const paraTop = (p: Para) => p.rows[0].baseline - p.lineHeight + DESCENT * p.rows[0].size;

/** Indents and tabs for a paragraph laid out between `left` and `right` (points). */
function paraGeometry(p: Para, left: number, right: number, stretchRight: number) {
  const first = p.rows[0];
  if (p.align === "center") {
    const c = (first.x0 + first.x1) / 2;
    const half = Math.max(1, Math.min(c - left, right - c));
    return { left: tw(c - half - left), right: tw(right - c - half), tabs: [] };
  }
  if (p.align === "right") return { left: 0, right: tw(Math.max(0, right - first.x1)), tabs: [] };
  const indent = Math.max(0, first.x0 - left);
  const tabs = first.items.slice(1).map((i) => tw(i.bbox[0] - left) - tw(indent)).filter((t) => t > 0);
  // Justified paragraphs end where their lines ended; other text may run past the edge rather than wrap.
  const r = p.align === "both" ? Math.max(0, right - Math.max(...p.rows.slice(0, -1).map((x) => x.x1))) : -stretchRight;
  return { left: tw(indent), right: tw(r), tabs };
}

// --- Pages --------------------------------------------------------------------

interface Margins {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

function contentBounds(plan: PagePlan): Box | null {
  const boxes: Box[] = [...plan.lines.map((l) => [l.bbox[0], l.baseline - singleLineHeight(l.size) + DESCENT * l.size, l.bbox[2], l.bbox[3]] as Box), ...plan.tables.map((t) => t.box)];
  if (!boxes.length) return null;
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}

function marginsFor(plans: PagePlan[]): Margins {
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.floor(v)));
  const b = plans.map(contentBounds).filter((x): x is Box => !!x);
  if (!b.length) return { top: 0, left: 0, right: 0, bottom: 0 };
  const { width, height } = plans[0];
  return {
    top: clamp(Math.min(...b.map((x) => x[1])) - 4, 54),
    left: clamp(Math.min(...b.map((x) => x[0])) - 2, 54),
    right: clamp(width - Math.max(...b.map((x) => x[2])) - 2, 54),
    bottom: clamp(height - Math.max(...b.map((x) => x[3])) - 4, 36),
  };
}

function cellXml(t: Table, c: Cell, row: number, font: string): string {
  const [x0, , x1] = cellBox(t, c);
  const w = tw(x1 - x0);
  const span = c.c1 - c.c0 + 1;
  const border = (side: string, e: Cell["top"]) =>
    e ? `<w:${side} w:val="single" w:sz="${Math.max(2, Math.min(96, Math.round(e.width * 8)))}" w:space="0" w:color="${e.color}"/>` : `<w:${side} w:val="nil"/>`;
  const start = row === c.r0;
  const tcPr =
    `<w:tcW w:w="${w}" w:type="dxa"/>` +
    (span > 1 ? `<w:gridSpan w:val="${span}"/>` : "") +
    (c.r1 > c.r0 ? (start ? `<w:vMerge w:val="restart"/>` : `<w:vMerge/>`) : "") +
    `<w:tcBorders>${border("top", c.top)}${border("left", c.left)}${border("bottom", c.bottom)}${border("right", c.right)}</w:tcBorders>` +
    (c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : "") +
    `<w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar>`;
  let body = "";
  if (start && c.lines.length) {
    let cursor = t.ys[c.r0];
    for (const p of paragraphs(rows(c.lines), x0, x1)) {
      fitBelow(p, cursor);
      const top = paraTop(p);
      const g = paraGeometry(p, x0, x1, 4);
      body += pXml(paraContent(p, font), { before: tw(top - cursor), line: tw(p.lineHeight), left: g.left, right: g.right, tabs: g.tabs, align: p.align, size: p.rows[0].size });
      cursor = Math.max(cursor, top) + p.lineHeight * p.rows.length;
    }
  } else body = pXml("", { line: HAIR });
  return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${body}</w:tc>`;
}

function tableXml(t: Table, marginLeft: number, font: string): string {
  const cols = t.xs.slice(1).map((x, i) => tw(x - t.xs[i]));
  let xml =
    `<w:tbl><w:tblPr><w:tblW w:w="${cols.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblInd w:w="${tw(t.xs[0] - marginLeft)}" w:type="dxa"/>` +
    `<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>` +
    `<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>` +
    `<w:tblGrid>${cols.map((c) => `<w:gridCol w:w="${c}"/>`).join("")}</w:tblGrid>`;
  for (let r = 0; r < t.ys.length - 1; r++) {
    xml += `<w:tr><w:trPr><w:trHeight w:val="${tw(t.ys[r + 1] - t.ys[r])}" w:hRule="exact"/></w:trPr>`;
    for (let c = 0; c < t.xs.length - 1; ) {
      const cell = t.cells.find((x) => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1);
      if (!cell) {
        // A hole in the grid (shouldn't happen): keep the columns lined up.
        xml += `<w:tc><w:tcPr><w:tcW w:w="${cols[c]}" w:type="dxa"/></w:tcPr>${pXml("", { line: HAIR })}</w:tc>`;
        c++;
        continue;
      }
      xml += cellXml(t, cell, r, font);
      c = cell.c1 + 1;
    }
    xml += `</w:tr>`;
  }
  return xml + `</w:tbl>`;
}

/** One page's body XML. `first` is true for the first page of a Word section (no page break needed). */
function pageXml(plan: PagePlan, m: Margins, media: Media, first: boolean, font: string): string {
  // Everything placed on the page itself (not in the text flow) hangs off a hairline first paragraph.
  let anchors = "";
  if (plan.image) anchors += anchorXml(media, media.add(plan.image), [0, 0, plan.width, plan.height], true);
  for (const f of plan.decor) anchors += anchorXml(media, media.colour(f.color), f.box, true);
  for (const p of plan.pictures) anchors += anchorXml(media, media.add(p.png), p.box, false);
  let xml = pXml(anchors, { line: HAIR, pageBreak: !first });
  let cursor = m.top + HAIR / TW;
  const left = m.left;
  const right = plan.width - m.right;

  type Block = { top: number; kind: "p"; p: Para } | { top: number; kind: "t"; t: Table };
  const blocks: Block[] = [
    ...paragraphs(rows(plan.lines), left, right).map((p) => ({ top: paraTop(p), kind: "p" as const, p })),
    ...plan.tables.map((t) => ({ top: t.box[1], kind: "t" as const, t })),
  ].sort((a, b) => a.top - b.top);

  for (const b of blocks) {
    if (b.kind === "t") {
      const gap = Math.max(HAIR, tw(b.top - cursor));
      xml += pXml("", { line: gap });
      cursor = Math.max(cursor + gap / TW, b.top);
      xml += tableXml(b.t, m.left, font);
      cursor = Math.max(cursor, b.t.box[3]);
      continue;
    }
    const p = b.p;
    if (fitBelow(p, cursor)) b.top = paraTop(p);
    const height = p.lineHeight * p.rows.length;
    // Footers and anything below the last table are pinned to the page, so nothing above can push them onto a new page.
    // So is anything that would otherwise run off the bottom of the page.
    const pinned = (b.top > plan.height * 0.88 && plan.tables.every((t) => t.box[3] <= b.top)) || cursor + height > plan.height - m.bottom - 2;
    if (b.top < cursor - 1.5 || pinned) {
      // It sits beside something already placed (text next to a table): put it in a frame at its exact spot.
      const x0 = Math.min(...p.rows.map((r) => r.x0));
      const x1 = Math.max(...p.rows.map((r) => r.x1));
      const g = paraGeometry(p, x0, x1 + 2, 0);
      const top = Math.min(b.top, plan.height - height - 0.5);
      xml += pXml(paraContent(p, font), { line: tw(p.lineHeight), left: g.left, right: 0, tabs: g.tabs, align: p.align === "both" ? "both" : "left", size: p.rows[0].size, frame: { x: tw(x0), y: tw(top), w: tw(x1 - x0 + p.rows[0].size), h: tw(height) } });
      continue;
    }
    // Text right at the bottom edge (a footer cut off by the scanner) is nudged up so it stays on its page.
    const limit = plan.height - m.bottom - 4;
    if (b.top + height > limit) b.top = Math.max(cursor, limit - height);
    const g = paraGeometry(p, left, right, m.right);
    xml += pXml(paraContent(p, font), { before: tw(b.top - cursor), line: tw(p.lineHeight), left: g.left, right: g.right, tabs: g.tabs, align: p.align, size: p.rows[0].size });
    cursor = b.top + height;
  }
  return xml;
}

const sectPr = (plan: PagePlan, m: Margins) =>
  `<w:sectPr><w:pgSz w:w="${tw(plan.width)}" w:h="${tw(plan.height)}"${plan.width > plan.height ? ' w:orient="landscape"' : ""}/>` +
  `<w:pgMar w:top="${tw(m.top)}" w:right="${tw(m.right)}" w:bottom="${tw(m.bottom)}" w:left="${tw(m.left)}" w:header="0" w:footer="0" w:gutter="0"/><w:docGrid w:linePitch="1"/></w:sectPr>`;

export function buildExactDocx(pages: XPage[], options: ExactOptions = {}): Uint8Array {
  const font = options.defaultFont || "Arial";
  const plans = pages.map(planPage);
  const media = new Media();
  // Pages of the same size share a Word section; a new size starts a new section.
  const sections: PagePlan[][] = [];
  for (const p of plans) {
    const s = sections[sections.length - 1];
    if (s && Math.abs(s[0].width - p.width) < 1 && Math.abs(s[0].height - p.height) < 1) s.push(p);
    else sections.push([p]);
  }
  let body = "";
  sections.forEach((s, si) => {
    const m = marginsFor(s.filter((p) => !p.image));
    s.forEach((p, pi) => {
      body += pageXml(p, m, media, pi === 0, font);
    });
    // A section's settings go in its last paragraph, except the final section's (end of the body).
    if (si < sections.length - 1) body += pXml("", { line: HAIR, sect: sectPr(s[0], m) });
    else body += sectPr(s[0], m);
  });

  const NS =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const f = esc(font);
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>` +
        `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
        `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ),
    "docProps/core.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(options.title ?? "Converted with Eish PDF")}</dc:title><dc:creator>Eish PDF</dc:creator></cp:coreProperties>`,
    ),
    "word/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>` +
        `${media.rels.join("")}</Relationships>`,
    ),
    "word/styles.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:eastAsia="${f}"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-ZA"/></w:rPr></w:rPrDefault>` +
        `<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
        `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
        `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
        `</w:styles>`,
    ),
    "word/settings.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    ),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}</w:body></w:document>`),
    ...media.files,
  };
  return zipSync(files);
}

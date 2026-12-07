// Reads a PDF page for the "exact layout" Word conversion: text lines with their
// fonts, plus the ruled lines, shaded boxes and pictures drawn on the page.
import * as mupdf from "mupdf";
import { fontFamilyName } from "./convert";
import type { Box, XFill, XLine, XPage, XPicture, XRule, XRun } from "./exactlayout";

type Pt = [number, number];

const hex = (c: ArrayLike<number>): string => {
  let rgb: number[];
  if (c.length === 3) rgb = [c[0], c[1], c[2]];
  else if (c.length === 1) rgb = [c[0], c[0], c[0]];
  else if (c.length === 4) rgb = [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
  else rgb = [0, 0, 0];
  return rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
};

const apply = (m: mupdf.Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Sub-paths of a path as point lists (page space); `curved` when any curve is present. */
function subpaths(path: mupdf.Path, ctm: mupdf.Matrix): { pts: Pt[]; closed: boolean; curved: boolean }[] {
  const out: { pts: Pt[]; closed: boolean; curved: boolean }[] = [];
  let cur: { pts: Pt[]; closed: boolean; curved: boolean } | null = null;
  path.walk({
    moveTo(x, y) {
      cur = { pts: [apply(ctm, x, y)], closed: false, curved: false };
      out.push(cur);
    },
    lineTo(x, y) {
      cur?.pts.push(apply(ctm, x, y));
    },
    curveTo(_a, _b, _c, _d, x, y) {
      if (cur) {
        cur.curved = true;
        cur.pts.push(apply(ctm, x, y));
      }
    },
    closePath() {
      if (cur) cur.closed = true;
    },
  });
  return out;
}

const bboxOf = (pts: Pt[]): Box => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];

/** An axis-aligned rectangle, if these points make one. */
function asRect(pts: Pt[]): Box | null {
  const p = pts.length >= 5 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.5 ? pts.slice(0, -1) : pts;
  if (p.length !== 4) return null;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [p[i], p[(i + 1) % 4]];
    if (Math.abs(a[0] - b[0]) > 0.5 && Math.abs(a[1] - b[1]) > 0.5) return null;
  }
  return bboxOf(p);
}

export interface ReadOptions {
  /** Pixels per point when cutting out drawings we can't rebuild (logos drawn as vectors). */
  pictureScale?: number;
}

/** Reads one page. `scanLike` is true when a picture covers most of the page (a scan, maybe with an OCR layer). */
export function readExactPage(doc: mupdf.Document, index: number, options: ReadOptions = {}): XPage & { scanLike: boolean } {
  const page = doc.loadPage(index);
  try {
    const [bx0, by0, bx1, by1] = page.getBounds();
    const width = bx1 - bx0;
    const height = by1 - by0;
    const shift = (b: Box): Box => [b[0] - bx0, b[1] - by0, b[2] - bx0, b[3] - by0];
    const rules: XRule[] = [];
    const fills: XFill[] = [];
    const pictures: XPicture[] = [];
    const art: Box[] = [];
    let imageArea = 0;

    const device = new mupdf.Device({
      fillPath(path, _evenOdd, ctm, _cs, color, alpha) {
        if (alpha < 0.05) return;
        for (const sp of subpaths(path, ctm)) {
          if (sp.pts.length < 2) continue;
          const rect = !sp.curved ? asRect(sp.pts) : null;
          if (rect) fills.push({ box: shift(rect), color: hex(color) });
          else art.push(shift(bboxOf(sp.pts)));
        }
      },
      strokePath(path, stroke, ctm, _cs, color, alpha) {
        if (alpha < 0.05) return;
        const width = Math.max(0.25, stroke.getLineWidth() * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])));
        const c = hex(color);
        for (const sp of subpaths(path, ctm)) {
          if (sp.curved) {
            art.push(shift(bboxOf(sp.pts)));
            continue;
          }
          const pts = sp.closed ? [...sp.pts, sp.pts[0]] : sp.pts;
          for (let i = 1; i < pts.length; i++) {
            const [a, b] = [pts[i - 1], pts[i]];
            if (Math.abs(a[0] - b[0]) <= 0.5 || Math.abs(a[1] - b[1]) <= 0.5) rules.push({ x0: a[0] - bx0, y0: a[1] - by0, x1: b[0] - bx0, y1: b[1] - by0, width, color: c });
            else art.push(shift(bboxOf([a, b])));
          }
        }
      },
      fillImage(image, ctm) {
        const corners = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
        const box = shift(bboxOf(corners));
        imageArea = Math.max(imageArea, (box[2] - box[0]) * (box[3] - box[1]));
        try {
          let pix = image.toPixmap();
          const cs = pix.getColorSpace();
          if (!cs || cs.getNumberOfComponents() > 3 || pix.getAlpha()) pix = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false);
          pictures.push({ box, png: pix.asPNG().slice() });
          pix.destroy();
        } catch {
          art.push(box);
        }
      },
    });
    page.run(device, mupdf.Matrix.identity);
    device.close();

    // Drawings we can't rebuild as Word shapes (circles, logos, charts) are cut out as pictures.
    const regions = mergeBoxes(art.filter((b) => (b[2] - b[0]) * (b[3] - b[1]) < width * height * 0.25 && b[2] - b[0] > 1 && b[3] - b[1] > 1));
    if (regions.length) {
      const scale = options.pictureScale ?? 3;
      const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, true, true);
      for (const r of regions) {
        const crop = cropPixmap(pix, r, scale);
        if (crop) pictures.push({ box: r, png: crop });
      }
      pix.destroy();
    }

    return { width, height, lines: readLines(page, bx0, by0), rules, fills, pictures, scanLike: imageArea >= width * height * 0.7 };
  } finally {
    page.destroy();
  }
}

/** Joins overlapping or touching boxes. */
export function mergeBoxes(boxes: Box[], pad = 1): Box[] {
  const out = boxes.map((b) => [...b] as Box);
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        const [a, b] = [out[i], out[j]];
        if (a[0] <= b[2] + pad && b[0] <= a[2] + pad && a[1] <= b[3] + pad && b[1] <= a[3] + pad) {
          out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
          out.splice(j, 1);
          merged = true;
        }
      }
    }
  }
  return out;
}

function cropPixmap(pix: mupdf.Pixmap, box: Box, scale: number): Uint8Array | null {
  const W = pix.getWidth();
  const H = pix.getHeight();
  const x0 = Math.max(0, Math.floor(box[0] * scale));
  const y0 = Math.max(0, Math.floor(box[1] * scale));
  const x1 = Math.min(W, Math.ceil(box[2] * scale));
  const y1 = Math.min(H, Math.ceil(box[3] * scale));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const n = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
  const src = pix.getPixels();
  const out = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, x1 - x0, y1 - y0], true);
  const dst = out.getPixels();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const s = (y * W + x) * n;
      const d = ((y - y0) * (x1 - x0) + (x - x0)) * 4;
      dst[d] = src[s];
      dst[d + 1] = src[s + 1];
      dst[d + 2] = src[s + 2];
      dst[d + 3] = n === 4 ? src[s + 3] : 255;
    }
  }
  const png = out.asPNG().slice();
  out.destroy();
  return png;
}

/** Text lines, split where a gap is wider than a few spaces (so table columns and tabbed text stay apart). */
function readLines(page: mupdf.Page, bx0: number, by0: number): XLine[] {
  const st = page.toStructuredText("preserve-whitespace");
  const lines: XLine[] = [];
  let cur: XLine | null = null;
  let lastRight = 0;
  let horizontal = true;
  const flush = () => {
    if (cur) {
      cur.runs = cur.runs.filter((r) => r.text.length);
      const last = cur.runs[cur.runs.length - 1];
      if (last) last.text = last.text.replace(/\s+$/, "");
      if (cur.runs.some((r) => r.text.trim())) lines.push(cur);
    }
    cur = null;
  };
  st.walk({
    beginLine(_bbox, _wmode, dir) {
      flush();
      horizontal = Math.abs(dir[1]) < 0.01 && dir[0] > 0;
    },
    onChar(c, origin, font, size, quad, color) {
      if (!horizontal) return;
      const x0 = Math.min(quad[0], quad[4]) - bx0;
      const x1 = Math.max(quad[2], quad[6]) - bx0;
      const y0 = Math.min(quad[1], quad[3]) - by0;
      const y1 = Math.max(quad[5], quad[7]) - by0;
      if (cur && x0 - lastRight > Math.max(size * 1.6, 9)) flush();
      if (!cur) {
        if (!c.trim()) return;
        cur = { runs: [], bbox: [x0, y0, x1, y1], baseline: origin[1] - by0, size: 0 };
      }
      const name = font.getName();
      const run: XRun = {
        text: c,
        size: Math.round(size * 2) / 2,
        bold: font.isBold() || /bold|black|heavy|semibold|demi/i.test(name),
        italic: font.isItalic() || /italic|oblique/i.test(name),
        color: hex(color),
        font: fontFamilyName(name),
      };
      const last = cur.runs[cur.runs.length - 1];
      if (last && last.size === run.size && last.bold === run.bold && last.italic === run.italic && last.color === run.color && last.font === run.font) last.text += c;
      else cur.runs.push(run);
      if (c.trim()) {
        cur.bbox = [Math.min(cur.bbox[0], x0), Math.min(cur.bbox[1], y0), Math.max(cur.bbox[2], x1), Math.max(cur.bbox[3], y1)];
        lastRight = x1;
      }
      cur.size = Math.max(cur.size, run.size);
    },
    endLine() {
      flush();
    },
  });
  flush();
  st.destroy();
  return lines;
}

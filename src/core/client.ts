// Promise-based wrapper around the PDF worker.
import workerUrl from "./worker.ts?worker&url";
import { diagnoseEngine, reloadOnce } from "./engine-check";
import type { ImageStore, PageEdit, PageSize, PdfInfo, PdfInput, Rotation } from "./pdf";
import type { ErrorKind, Request, Response } from "./protocol";
import type { OcrWord, TextLine } from "./text";
import type { ImageOptions } from "./convert";
import type { Slide } from "./slides";
import type { Comparison, CompareOptions, DocText } from "./compare";
import type { PreparedPdf, SignatureInfo } from "./signing";
import type { ScanImage } from "./scanimage";
import type { XPage } from "./exactlayout";
import type { SignatureReport } from "../sign/validate";
import type { CompressResult, Comment, FormField, PageImage, PdfaReport, PagePlan, Properties, Protection, RedactOptions, RedactResult, SearchHit, Squeeze, StampOptions } from "./pageops";

export class PdfError extends Error {
  constructor(public readonly kind: ErrorKind, message: string) {
    super(message);
    this.name = "PdfError";
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

let worker: Worker | undefined;
let ready: Promise<void> | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

/** How long the engine gets to start before we call it stuck (a big download on a slow line is fine). */
const START_TIMEOUT_MS = 90_000;

const failPending = (error: PdfError) => {
  for (const p of pending.values()) p.reject(error);
  pending.clear();
};

function start(): Promise<void> {
  if (ready) return ready;
  const attempt = new Promise<void>((resolve, reject) => {
    let w: Worker;
    try {
      w = new Worker(workerUrl, { type: "module" });
    } catch (err) {
      void diagnoseEngine(workerUrl, { message: err instanceof Error ? err.message : String(err) }).then((d) => reject(new PdfError("error", d.message)));
      return;
    }
    worker = w;
    let started = false;
    const giveUp = async (raw?: { message?: string; filename?: string; lineno?: number }) => {
      clearTimeout(timer);
      w.terminate();
      if (worker === w) worker = undefined;
      const d = await diagnoseEngine(workerUrl, raw);
      // An out-of-date page fixes itself with one reload.
      if (d.stale && reloadOnce()) return;
      reject(new PdfError("error", d.message));
    };
    const timer = setTimeout(() => void giveUp({ message: "it took too long to start" }), START_TIMEOUT_MS);
    w.onerror = (e) => {
      e.preventDefault();
      if (!started) return void giveUp({ message: e.message, filename: e.filename, lineno: e.lineno });
      // It was working and then died (usually out of memory on a very big file): let the next action start a fresh one.
      w.terminate();
      if (worker === w) (worker = undefined), (ready = undefined);
      failPending(new PdfError("error", "The PDF engine stopped, most likely because the file was too big for this device's memory. Try a smaller file, or refresh the page."));
    };
    w.onmessageerror = () => failPending(new PdfError("error", "The PDF engine sent something this browser couldn't read. Try refreshing."));
    w.onmessage = (event: MessageEvent<Response | { ready: true }>) => {
      const msg = event.data;
      if ("ready" in msg) {
        started = true;
        clearTimeout(timer);
        return resolve();
      }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new PdfError(msg.kind, msg.message));
    };
  });
  ready = attempt;
  // A failed start isn't remembered: the next action tries again.
  attempt.catch(() => {
    if (ready === attempt) ready = undefined;
  });
  return attempt;
}

async function call<T>(req: DistributiveOmit<Request, "id">): Promise<T> {
  await start();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker!.postMessage({ ...req, id });
  });
}

/** Starts loading the PDF engine early so the first action feels instant. */
export function warmUp(): Promise<void> {
  return start();
}

// Inputs are copied (not transferred) so the UI keeps the original bytes for retries.
export const pdf = {
  inspect: (input: PdfInput) => call<PdfInfo>({ op: "inspect", input }),
  unlock: (input: PdfInput) => call<Uint8Array>({ op: "unlock", input }),
  merge: (inputs: PdfInput[]) => call<Uint8Array>({ op: "merge", inputs }),
  split: (input: PdfInput, groups: number[][]) => call<Uint8Array[]>({ op: "split", input, groups }),
  edit: (input: PdfInput, pages: PageEdit[], images: ImageStore = {}) => call<Uint8Array>({ op: "edit", input, pages, images }),
  open: (input: PdfInput) => call<{ session: number; pages: PageSize[] }>({ op: "open", input }),
  render: (session: number, page: number, scale: number, rotate: Rotation = 0) =>
    call<Uint8Array>({ op: "render", session, page, scale, rotate }),
  close: (session: number) => call<null>({ op: "close", session }),
  lines: (session: number, page: number) => call<TextLine[]>({ op: "lines", session, page }),
  /** Pictures on the page (logos, letterheads), as boxes in page space. */
  pictures: (session: number, page: number) => call<[number, number, number, number][]>({ op: "pictures", session, page }),
  /** The page's scan picture and where its pixels sit, or null if it isn't a simple scan. */
  scanImage: (session: number, page: number) => call<ScanImage | null>({ op: "scanImage", session, page }),
  hasText: (session: number, page: number) => call<boolean>({ op: "hasText", session, page }),
  /** A page read for the exact-layout Word conversion (text, ruled lines, shading, pictures). */
  exactPage: (session: number, page: number) => call<XPage & { scanLike: boolean }>({ op: "exactPage", session, page }),
  ocrLayer: (session: number, page: number, words: OcrWord[]) => call<null>({ op: "ocrLayer", session, page, words }),
  save: (session: number) => call<Uint8Array>({ op: "save", session }),
  toPdf: (bytes: Uint8Array, name: string) => call<Uint8Array>({ op: "toPdf", bytes, name }),
  htmlToPdf: (html: string, landscape = false) => call<Uint8Array>({ op: "htmlToPdf", html, landscape }),
  slidesToPdf: (slides: Slide[]) => call<Uint8Array>({ op: "slidesToPdf", slides }),
  imagesToPdf: (images: Uint8Array[], options: ImageOptions) => call<Uint8Array>({ op: "imagesToPdf", images, options }),
  pdfToText: (input: PdfInput) => call<string>({ op: "pdfToText", input }),
  pdfToHtml: (input: PdfInput) => call<string>({ op: "pdfToHtml", input }),
  pdfToImages: (input: PdfInput, format: "png" | "jpg", dpi: number) => call<Uint8Array[]>({ op: "pdfToImages", input, format, dpi }),
  pdfToDocx: (input: PdfInput, title: string) => call<Uint8Array>({ op: "pdfToDocx", input, title }),
  pdfLines: (input: PdfInput) => call<string[][]>({ op: "pdfLines", input }),
  prepareSign: (bytes: Uint8Array, info: SignatureInfo) => call<PreparedPdf>({ op: "prepareSign", bytes, info }),
  organize: (input: PdfInput, plan: PagePlan[]) => call<Uint8Array>({ op: "organize", input, plan }),
  rebuildPages: (input: PdfInput, images: (PageImage | null)[]) => call<Uint8Array>({ op: "rebuildPages", input, images }),
  listComments: (input: PdfInput) => call<Comment[]>({ op: "listComments", input }),
  saveComments: (input: PdfInput, comments: Comment[]) => call<Uint8Array>({ op: "saveComments", input, comments }),
  checkPdfa: (input: PdfInput) => call<PdfaReport>({ op: "checkPdfa", input }),
  preparePdfa: (input: PdfInput) => call<Uint8Array>({ op: "preparePdfa", input }),
  flatten: (input: PdfInput, dpi: number) => call<Uint8Array>({ op: "flatten", input, dpi }),
  validateSignatures: (bytes: Uint8Array) => call<SignatureReport[]>({ op: "validateSignatures", bytes }),
  compress: (input: PdfInput, level: Squeeze) => call<CompressResult>({ op: "compress", input, level }),
  redact: (input: PdfInput, options: RedactOptions) => call<RedactResult>({ op: "redact", input, options }),
  protect: (input: PdfInput, protection: Protection) => call<Uint8Array>({ op: "protect", input, protection }),
  stamp: (input: PdfInput, options: StampOptions) => call<Uint8Array>({ op: "stamp", input, options }),
  formFields: (input: PdfInput) => call<FormField[]>({ op: "formFields", input }),
  fillForm: (input: PdfInput, values: Record<string, string>, flatten: boolean) => call<Uint8Array>({ op: "fillForm", input, values, flatten }),
  readProps: (input: PdfInput) => call<Properties>({ op: "readProps", input }),
  writeProps: (input: PdfInput, props: Properties) => call<Uint8Array>({ op: "writeProps", input, props }),
  search: (session: number, needle: string) => call<SearchHit[]>({ op: "search", session, needle }),
  compare: (base: DocText, others: DocText[], options: CompareOptions) => call<Comparison[]>({ op: "compare", base, others, options }),
};

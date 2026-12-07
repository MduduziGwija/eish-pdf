import type { ImageStore, PageEdit, PdfInput, Rotation } from "./pdf";
import type { OcrWord } from "./text";
import type { ImageOptions } from "./convert";
import type { Slide } from "./slides";
import type { CompareOptions, DocText } from "./compare";
import type { SignatureInfo } from "./signing";
import type { PagePlan, Squeeze, RedactOptions, Protection, StampOptions, Properties, PageImage, Comment } from "./pageops";

export type Request =
  | { id: number; op: "inspect"; input: PdfInput }
  | { id: number; op: "unlock"; input: PdfInput }
  | { id: number; op: "merge"; inputs: PdfInput[] }
  | { id: number; op: "split"; input: PdfInput; groups: number[][] }
  | { id: number; op: "edit"; input: PdfInput; pages: PageEdit[]; images: ImageStore }
  // Sessions keep a document open in the worker for fast page rendering.
  | { id: number; op: "open"; input: PdfInput }
  | { id: number; op: "render"; session: number; page: number; scale: number; rotate: Rotation }
  | { id: number; op: "close"; session: number }
  | { id: number; op: "lines"; session: number; page: number }
  | { id: number; op: "hasText"; session: number; page: number }
  | { id: number; op: "exactPage"; session: number; page: number }
  | { id: number; op: "scanImage"; session: number; page: number }
  | { id: number; op: "pictures"; session: number; page: number }
  | { id: number; op: "ocrLayer"; session: number; page: number; words: OcrWord[] }
  | { id: number; op: "save"; session: number }
  | { id: number; op: "toPdf"; bytes: Uint8Array; name: string }
  | { id: number; op: "htmlToPdf"; html: string; landscape: boolean }
  | { id: number; op: "slidesToPdf"; slides: Slide[] }
  | { id: number; op: "imagesToPdf"; images: Uint8Array[]; options: ImageOptions }
  | { id: number; op: "pdfToText"; input: PdfInput }
  | { id: number; op: "pdfToHtml"; input: PdfInput }
  | { id: number; op: "pdfToImages"; input: PdfInput; format: "png" | "jpg"; dpi: number }
  | { id: number; op: "pdfToDocx"; input: PdfInput; title: string }
  | { id: number; op: "pdfLines"; input: PdfInput }
  | { id: number; op: "prepareSign"; bytes: Uint8Array; info: SignatureInfo }
  | { id: number; op: "organize"; input: PdfInput; plan: PagePlan[] }
  | { id: number; op: "rebuildPages"; input: PdfInput; images: (PageImage | null)[] }
  | { id: number; op: "listComments"; input: PdfInput }
  | { id: number; op: "saveComments"; input: PdfInput; comments: Comment[] }
  | { id: number; op: "checkPdfa"; input: PdfInput }
  | { id: number; op: "preparePdfa"; input: PdfInput }
  | { id: number; op: "flatten"; input: PdfInput; dpi: number }
  | { id: number; op: "validateSignatures"; bytes: Uint8Array }
  | { id: number; op: "compress"; input: PdfInput; level: Squeeze }
  | { id: number; op: "redact"; input: PdfInput; options: RedactOptions }
  | { id: number; op: "protect"; input: PdfInput; protection: Protection }
  | { id: number; op: "stamp"; input: PdfInput; options: StampOptions }
  | { id: number; op: "formFields"; input: PdfInput }
  | { id: number; op: "fillForm"; input: PdfInput; values: Record<string, string>; flatten: boolean }
  | { id: number; op: "readProps"; input: PdfInput }
  | { id: number; op: "writeProps"; input: PdfInput; props: Properties }
  | { id: number; op: "search"; session: number; needle: string }
  | { id: number; op: "compare"; base: DocText; others: DocText[]; options: CompareOptions };

export type ErrorKind = "password" | "not-pdf" | "error";

export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; kind: ErrorKind; message: string };

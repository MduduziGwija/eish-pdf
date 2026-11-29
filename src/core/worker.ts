/// <reference lib="webworker" />
// The worker's front door. It fetches the PDF engine's WebAssembly file itself, so it
// can fall back to a copy under another name when the usual one can't be downloaded
// (work networks often block ".wasm" files but let ".bin" through), and only then
// loads the engine (worker-main.ts), which posts "ready".
import wasmUrl from "../../node_modules/mupdf/dist/mupdf-wasm.wasm?url";

/** Same bytes as the .wasm file, under a name filters don't single out (see vite.config.ts). */
const FALLBACK_NAME = "mupdf-engine.bin";

async function fetchEngine(): Promise<ArrayBuffer> {
  // A variable, not a literal, so the build doesn't try to bundle it.
  const name = FALLBACK_NAME;
  const sources = [wasmUrl, new URL(name, import.meta.url).href];
  const problems: string[] = [];
  for (const src of sources) {
    const label = src.split("/").pop();
    try {
      const res = await fetch(src);
      if (!res.ok) {
        problems.push(`${label}: HTTP ${res.status}`);
        continue;
      }
      const bytes = await res.arrayBuffer();
      const magic = new Uint8Array(bytes, 0, 4);
      // "\0asm": anything else is a filter's error page or a damaged download.
      if (bytes.byteLength < 1_000_000 || magic[0] !== 0 || magic[1] !== 0x61 || magic[2] !== 0x73 || magic[3] !== 0x6d) {
        problems.push(`${label}: not the engine file (${bytes.byteLength} bytes)`);
        continue;
      }
      return bytes;
    } catch (err) {
      problems.push(`${label}: ${err instanceof Error ? err.message : "couldn't be reached"}`);
    }
  }
  throw new Error(`the engine's file couldn't be downloaded (${problems.join("; ")})`);
}

(globalThis as Record<string, unknown>)["$libmupdf_wasm_Module"] = { wasmBinary: await fetchEngine() };
await import("./worker-main");

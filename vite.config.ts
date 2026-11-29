import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** Ships the PDF engine's WebAssembly file a second time as ".bin", for networks that block ".wasm" downloads. */
const engineCopy = {
  name: "engine-bin-copy",
  generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: Uint8Array }) => void }) {
    this.emitFile({ type: "asset", fileName: "assets/mupdf-engine.bin", source: readFileSync("node_modules/mupdf/dist/mupdf-wasm.wasm") });
  },
};

export default defineConfig({
  plugins: [engineCopy],
  // Relative base so the site works from any sub-path (e.g. GitHub Pages /eish-pdf/).
  base: "./",
  build: { target: "esnext" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"] },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});

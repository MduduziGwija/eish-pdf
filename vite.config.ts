import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** Ships the PDF engine's WebAssembly file a second time as ".bin", for networks that block ".wasm" downloads. */
const engineCopy = {
  name: "engine-bin-copy",
  generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: Uint8Array }) => void }) {
    this.emitFile({ type: "asset", fileName: "assets/mupdf-engine.bin", source: readFileSync("node_modules/mupdf/dist/mupdf-wasm.wasm") });
  },
};

/** The app's version (package.json) and the commit it was built from, shown in the footer. */
const version: string = JSON.parse(readFileSync("package.json", "utf8")).version;
const commit = (() => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
})();

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commit) },
  plugins: [engineCopy],
  // Relative base so the site works from any sub-path (e.g. GitHub Pages /eish-pdf/).
  base: "./",
  build: { target: "esnext" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"] },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});

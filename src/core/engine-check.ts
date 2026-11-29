// When the PDF engine can't start, work out why in plain words. The causes are
// almost never bugs in the page: a stale tab after an update, a blocked download
// (work networks and filters often block .wasm files), or a browser that has
// WebAssembly switched off (iPhone Lockdown Mode, some enhanced-security modes).

export interface Diagnosis {
  /** What to tell the person. */
  message: string;
  /** The page is out of date: reloading once should fix it. */
  stale: boolean;
}

// The smallest valid WebAssembly module: just the header.
const EMPTY_MODULE = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);

async function reachable(url: string): Promise<{ ok: boolean; status: number; type: string; text?: string }> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    const type = res.headers.get("content-type") ?? "";
    return { ok: res.ok, status: res.status, type, text: res.ok && /javascript|text/.test(type) ? await res.text() : undefined };
  } catch {
    return { ok: false, status: 0, type: "" };
  }
}

/** Looks at the browser and at the engine's files to explain a failed start-up. */
export async function diagnoseEngine(workerUrl: string, raw?: { message?: string; filename?: string; lineno?: number }): Promise<Diagnosis> {
  if (typeof WebAssembly === "undefined") {
    return { stale: false, message: "This browser has WebAssembly switched off, and the PDF engine needs it. On an iPhone that's Lockdown Mode; on a work computer it can be a security setting. Try another browser, or allow it for this site." };
  }
  try {
    new WebAssembly.Module(EMPTY_MODULE);
  } catch {
    return { stale: false, message: "This browser is blocking WebAssembly from running, and the PDF engine needs it. A security mode (Lockdown Mode on iPhone, enhanced security on a work computer) is the usual cause. Try another browser or allow it for this site." };
  }
  const script = await reachable(workerUrl);
  if (!script.ok) {
    return script.status === 404
      ? { stale: true, message: "This page was open while the site was updated, so its engine files have moved. Reloading the page fixes it." }
      : { stale: false, message: "The PDF engine's file couldn't be downloaded. Check your connection. On a work network, a filter may be blocking it: ask IT to allow this site's .js and .wasm files." };
  }
  // The WebAssembly file the worker loads next.
  const name = /mupdf-wasm[\w.-]*\.wasm/.exec(script.text ?? "")?.[0];
  if (name) {
    const wasm = await reachable(new URL(name, workerUrl).href);
    if (!wasm.ok) {
      return wasm.status === 404
        ? { stale: true, message: "This page was open while the site was updated, so its engine files have moved. Reloading the page fixes it." }
        : { stale: false, message: "The PDF engine (a .wasm file) couldn't be downloaded. Check your connection. On a work network or PC, a filter may be blocking .wasm files: ask IT to allow them for this site, or try your phone's data." };
    }
    if (!/wasm/i.test(wasm.type)) {
      return { stale: false, message: `Something between you and this site (a work filter or proxy) changed the PDF engine's file${wasm.type ? ` (it arrived as ${wasm.type.split(";")[0]})` : ""}. Try another network or browser, or ask IT to allow .wasm files.` };
    }
  }
  const where = raw?.filename ? ` (${raw.filename.split("/").pop()}${raw.lineno ? `:${raw.lineno}` : ""})` : "";
  return { stale: false, message: `The PDF engine couldn't start in this browser${raw?.message ? `: ${raw.message}` : ""}${where}. Try refreshing, or another browser. If it keeps happening, tell the developer which browser and device this is.` };
}

const RELOAD_FLAG = "eish-engine-reload";

/** Reloads the page once when it is out of date. Returns true if a reload was started. */
export function reloadOnce(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, "1");
  } catch {
    return false;
  }
  location.reload();
  return true;
}

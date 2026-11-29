import { beforeAll, describe, expect, it } from "vitest";
import { prepareForSigning } from "../src/core/signing";
import { createTestIdentity, signPrepared, type Identity } from "../src/sign/certificate";
import { validateSignatures } from "../src/sign/validate";
import { makePdf } from "./fixtures";

let id: Identity;
beforeAll(async () => {
  ({ identity: id } = await createTestIdentity("Thandi Nkosi", "thandi@example.co.za", "pw"));
}, 30_000);

const signed = () => signPrepared(prepareForSigning(makePdf(1), { name: "Thandi Nkosi", reason: "Approved", location: "Pretoria" }), id);

describe("signature validation", () => {
  it("accepts an untouched signed file and reads who signed", () => {
    const [r] = validateSignatures(signed());
    expect(r.status).toBe("valid");
    expect(r.digestOk && r.signatureOk && r.coversWholeFile).toBe(true);
    expect(r.signer).toBe("Thandi Nkosi");
    expect(r.selfSigned).toBe(true);
    expect(r.reason).toBe("Approved");
    expect(r.location).toBe("Pretoria");
    expect(r.signedAt).toBeInstanceOf(Date);
    expect(r.certInDate).toBe(true);
  });
  it("spots a changed document", () => {
    const bytes = signed().slice();
    const at = new TextDecoder("latin1").decode(bytes).indexOf("Page 1");
    bytes[at >= 0 ? at + 5 : 100] ^= 1;
    const [r] = validateSignatures(bytes);
    expect(r.status).toBe("invalid");
    expect(r.digestOk).toBe(false);
  });
  it("spots a forged signature value", () => {
    const bytes = signed().slice();
    const text = new TextDecoder("latin1").decode(bytes);
    const start = text.indexOf("/Contents <") + 11;
    const slot = text.slice(start, text.indexOf(">", start));
    // The last non-zero hex digit is the end of the real signature (the rest is padding): damage a digit well inside it.
    const end = start + slot.replace(/0+$/, "").length;
    const at = end - 40;
    bytes[at] = bytes[at] === 0x41 ? 0x42 : 0x41;
    const [r] = validateSignatures(bytes);
    expect(r.status).toBe("invalid");
  });
  it("notices edits added after signing", () => {
    const base = signed();
    const extra = new TextEncoder().encode("\n% added later\n");
    const bytes = new Uint8Array(base.length + extra.length);
    bytes.set(base);
    bytes.set(extra, base.length);
    const [r] = validateSignatures(bytes);
    expect(r.digestOk && r.signatureOk).toBe(true);
    expect(r.coversWholeFile).toBe(false);
    expect(r.status).toBe("later-changes");
  });
  it("reports no signatures for a plain PDF", () => {
    expect(validateSignatures(makePdf(1))).toEqual([]);
  });
});

import { signatureDer } from "../src/sign/validate";

describe("signature bytes", () => {
  it("keeps a signature whose last byte is 00 and drops only the padding", () => {
    // SEQUENCE { INTEGER 0 } is 30 03 02 01 00: it ends in 00, then the slot is padded with zeros.
    const der = signatureDer("3003020100" + "0".repeat(40));
    expect([...der].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("")).toBe("3003020100");
    // A long form length (0x81 0x80 = 128 bytes of content).
    const long = signatureDer("3081" + "80" + "ab".repeat(128) + "0".repeat(30));
    expect(long.length).toBe(131);
  });
});

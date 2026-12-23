import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { uuidFromName } from "./uuid";
import { idSchema } from "./wire";

const DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

/** The same uuid, worked out with Node's own SHA-1. */
function expected(name: string, namespace: string): string {
  const bytes = createHash("sha1").update(Buffer.from(namespace.replaceAll("-", ""), "hex")).update(name).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

describe("a uuid from a name", () => {
  it("is the one everybody else works out for a well-known name", () => {
    expect(uuidFromName("www.example.com", DNS)).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("agrees with Node's SHA-1 for names of every length around a block's end", () => {
    for (const length of [0, 1, 38, 39, 40, 47, 48, 55, 56, 63, 64, 100, 119, 120, 500]) {
      const name = "kept-é".repeat(length).slice(0, length);
      expect(uuidFromName(name, DNS)).toBe(expected(name, DNS));
    }
  });

  it("is the same for the same name, different for another, and an id the account takes", () => {
    expect(uuidFromName("kept-27205", DNS)).toBe(uuidFromName("kept-27205", DNS));
    expect(uuidFromName("kept-27205", DNS)).not.toBe(uuidFromName("kept-27206", DNS));
    expect(idSchema.safeParse(uuidFromName("kept-27205", DNS)).success).toBe(true);
  });
});

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { isSafeZipPath, zipFiles } from "./zip";

const when = new Date("2026-12-22T19:30:00.000Z");

describe("isSafeZipPath", () => {
  it.each(["README.txt", "logs.csv", "reviews/2025-12-19-orbit.txt", "want-to-watch.csv"])("allows %s", (path) => {
    expect(isSafeZipPath(path)).toBe(true);
  });

  it.each(["../x.txt", "reviews/../../x", "/etc/passwd", "a\\b.txt", ".hidden", "reviews/.hidden", "a//b", "a b.txt", "", "a/"])(
    "refuses %j",
    (path) => {
      expect(isSafeZipPath(path)).toBe(false);
    },
  );
});

describe("zipFiles", () => {
  it("packs files that unpack to the same text, accents and all", () => {
    const files = { "README.txt": "Hello\n", "reviews/2025-12-19-orbit.txt": "Director’s cut, “quoted”, café\n" };
    const unpacked = unzipSync(zipFiles(files, when));
    expect(Object.keys(unpacked).sort()).toEqual(Object.keys(files).sort());
    for (const [path, text] of Object.entries(files)) expect(strFromU8(unpacked[path])).toBe(text);
  });

  it("throws on an unsafe path and packs nothing", () => {
    expect(() => zipFiles({ "../escape.txt": "x" }, when)).toThrow();
  });
});

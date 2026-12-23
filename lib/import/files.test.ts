import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { IMPORT_MAX_UNZIPPED_BYTES, IMPORT_MAX_ZIP_BYTES, LISTS_MAX } from "@/lib/config";
import { ImportError } from "@/lib/letterboxd/parse";
import { expectedFile, filmsToMatch, readPickedFiles, readWholeExport, unzipExport, type PickedFile } from "./files";

// Every film and list here is made up. Never add a real person's export.
const RATINGS = "Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,A Quiet Orbit,2019,https://boxd.it/aaaa,5\n";
const SAVED = "Date,Name,Year,Letterboxd URI\n2026-02-01,Halogen,2022,https://boxd.it/bbbb\n2026-02-02,A Quiet Orbit,2019,https://boxd.it/aaaa\n";
const list = (name: string, films: string) =>
  `Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-03-02,${name},,https://boxd.it/${name},\n\nPosition,Name,Year,URL,Description\n${films}`;
const REWATCH = list("Rewatch", "1,Nine Pears,1987,https://boxd.it/cccc,Again\n2,Halogen,2022,https://boxd.it/bbbb,\n");

const makeZip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

/** A chosen file, as a browser would hand it over. `size` can lie, to stand in for a huge file without making one. */
function picked(path: string, content: string | Uint8Array, size?: number): PickedFile & { opened: () => boolean } {
  const bytes = typeof content === "string" ? strToU8(content) : content;
  let opened = false;
  return {
    path,
    file: {
      size: size ?? bytes.byteLength,
      arrayBuffer: async () => {
        opened = true;
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      },
    },
    opened: () => opened,
  };
}

describe("expectedFile", () => {
  it("knows the films files and the saved-for-later file at the top, whatever their case", () => {
    expect(expectedFile("ratings.csv")).toEqual({ kind: "films", name: "ratings.csv" });
    expect(expectedFile("Diary.CSV")).toEqual({ kind: "films", name: "diary.csv" });
    expect(expectedFile("watchlist.csv")).toEqual({ kind: "saved" });
  });

  it("knows a CSV file directly inside the lists folder", () => {
    expect(expectedFile("lists/films-to-rewatch.csv")).toEqual({ kind: "list" });
    expect(expectedFile("lists/.csv")).toBeNull();
    expect(expectedFile("lists/notes.txt")).toBeNull();
    expect(expectedFile("lists/deeper/one.csv")).toBeNull();
  });

  it("reads nothing anywhere else", () => {
    for (const path of ["deleted/ratings.csv", "../ratings.csv", "lists/../ratings.csv", "likes/films.csv", "profile.csv", "/ratings.csv", "ratings.csv/", "lists\\..\\x.csv"]) {
      expect(expectedFile(path), path).toBeNull();
    }
  });
});

describe("unzipExport and readWholeExport", () => {
  it("reads the films, the saved-for-later file and the lists out of one zip", () => {
    const whole = readWholeExport(unzipExport(makeZip({ "ratings.csv": RATINGS, "watchlist.csv": SAVED, "lists/rewatch.csv": REWATCH })));
    expect(whole.films).toEqual([{ title: "A Quiet Orbit", year: 2019, rating: 5, review: null, undatedReview: null }]);
    expect(whole.wanted).toEqual([
      { title: "Halogen", year: 2022 },
      { title: "A Quiet Orbit", year: 2019 },
    ]);
    expect(whole.lists).toHaveLength(1);
    expect(whole.lists[0]).toMatchObject({ name: "Rewatch", films: [{ title: "Nine Pears" }, { title: "Halogen" }] });
    expect(whole.warnings).toEqual([]);
  });

  it("skips a list file it cannot read, and says how many", () => {
    const whole = readWholeExport(
      unzipExport(makeZip({ "ratings.csv": RATINGS, "lists/rewatch.csv": REWATCH, "lists/broken.csv": "\u0000\u0001 not a list", "lists/empty.csv": "" })),
    );
    expect(whole.lists.map((one) => one.name)).toEqual(["Rewatch"]);
    expect(whole.warnings).toEqual(["2 list files could not be read, so they were skipped."]);
  });

  it("brings no more lists than a person may have, and says how many were left out", () => {
    const files: Record<string, string> = { "ratings.csv": RATINGS };
    for (let n = 0; n < LISTS_MAX + 2; n++) files[`lists/list-${String(n).padStart(2, "0")}.csv`] = list(`List${n}`, "1,Halogen,2022,,\n");
    const whole = readWholeExport(unzipExport(makeZip(files)));
    expect(whole.lists).toHaveLength(LISTS_MAX);
    expect(whole.warnings).toEqual([`Up to ${LISTS_MAX} lists can be brought over, so 2 lists were left out.`]);
  });

  it("reads an export that has only a saved-for-later file", () => {
    const whole = readWholeExport(unzipExport(makeZip({ "watchlist.csv": SAVED })));
    expect(whole.films).toEqual([]);
    expect(whole.wanted).toHaveLength(2);
  });

  it("does not read a file by a path inside the zip, only the names it expects", () => {
    const zip = makeZip({ "../ratings.csv": RATINGS, "deleted/ratings.csv": RATINGS, "lists/../watchlist.csv": SAVED, "holiday.csv": "Name\nHalogen\n" });
    expect(() => readWholeExport(unzipExport(zip))).toThrow(/not a Letterboxd export/);
  });

  it("says so when the bytes are not a zip, and when the export has no films", () => {
    expect(() => unzipExport(strToU8("just some text"))).toThrow(/not a zip we can read/);
    expect(() => readWholeExport(unzipExport(makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n" })))).toThrow(/no films in it/);
  });
});

describe("filmsToMatch", () => {
  it("has every film once, with the logged films first and in their own order", () => {
    const whole = readWholeExport(unzipExport(makeZip({ "ratings.csv": RATINGS, "watchlist.csv": SAVED, "lists/rewatch.csv": REWATCH })));
    expect(filmsToMatch(whole)).toEqual([
      { title: "A Quiet Orbit", year: 2019 },
      { title: "Halogen", year: 2022 },
      { title: "Nine Pears", year: 1987 },
    ]);
  });
});

describe("readPickedFiles", () => {
  it("reads a zip", async () => {
    const whole = await readPickedFiles([picked("letterboxd-someone.zip", makeZip({ "ratings.csv": RATINGS, "watchlist.csv": SAVED }))]);
    expect(whole.films).toHaveLength(1);
    expect(whole.wanted).toHaveLength(2);
  });

  it("reads loose CSV files chosen together, the same as the zip", async () => {
    const zipped = await readPickedFiles([picked("export.zip", makeZip({ "ratings.csv": RATINGS, "watchlist.csv": SAVED }))]);
    const loose = await readPickedFiles([picked("watchlist.csv", SAVED), picked("ratings.csv", RATINGS)]);
    expect(loose).toEqual(zipped);
  });

  it("reads a dropped folder: the expected names at its top and its lists, and opens nothing else", async () => {
    const stray = picked("holiday.csv", "Name\nHalogen\n");
    const deleted = picked("deleted/ratings.csv", RATINGS);
    const whole = await readPickedFiles([picked("ratings.csv", RATINGS), picked("lists/rewatch.csv", REWATCH), stray, deleted]);
    expect(whole.films).toHaveLength(1);
    expect(whole.lists.map((one) => one.name)).toEqual(["Rewatch"]);
    expect(stray.opened()).toBe(false);
    expect(deleted.opened()).toBe(false);
  });

  it("turns away files that are not from an export", async () => {
    await expect(readPickedFiles([picked("holiday.csv", "Name\nHalogen\n"), picked("notes.txt", "hello")])).rejects.toThrow(/not a Letterboxd export/);
    await expect(readPickedFiles([])).rejects.toThrow(ImportError);
  });

  it("turns away loose files that are too large together, before opening any", async () => {
    const big = picked("ratings.csv", RATINGS, IMPORT_MAX_UNZIPPED_BYTES);
    const other = picked("diary.csv", RATINGS, 1);
    await expect(readPickedFiles([big, other])).rejects.toThrow(/too large/);
    expect(big.opened() || other.opened()).toBe(false);
  });

  it("turns away a zip over the limit before opening it", async () => {
    const zip = picked("export.zip", "", IMPORT_MAX_ZIP_BYTES + 1);
    await expect(readPickedFiles([zip])).rejects.toThrow(/over 20 MB/);
    expect(zip.opened()).toBe(false);
  });
});

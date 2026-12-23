import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { EXPORT_JSON_NAME, IMPORT_MAX_ZIP_BYTES } from "@/lib/config";
import { buildExportFiles } from "@/lib/export/build";
import { zipFiles } from "@/lib/export/zip";
import { ImportError } from "@/lib/letterboxd/parse";
import { decodeText, detectSource, NOT_RECOGNISED, problemWithChosenFile, readChosenFile, readPicked } from "./detect";

// Every film here is made up. Never add a real person's file.
const NOW = "2026-12-22T10:00:00.000Z";
const makeZip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

const letterboxd = makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-01,Orbit,2019,,4\n" });
const ours = zipFiles(
  buildExportFiles({
    logs: [
      {
        id: "a",
        filmId: "orbit",
        title: "Orbit",
        year: 2019,
        directors: [],
        tmdbId: 101,
        watchedOn: "2026-03-01",
        rating: 4,
        text: "Slow and lovely.",
        didNotFinish: false,
        onlyMe: true,
        spoilers: false,
        rewatch: false,
        tags: [],
        unpublished: false,
      },
    ],
    wantToWatch: [],
    lists: [],
    exportedAt: NOW,
  }),
  new Date(NOW),
);
const imdb = strToU8(
  "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\ntt9000001,8,2026-01-04,Orbit,Orbit,,Movie,7.1,104,2019,Drama,1200,2019-05-02,Ada Verne\n",
);
const plain = strToU8("\ufeffTitle,Year,Rating\nOrbit,2019,4\n");

describe("problemWithChosenFile", () => {
  it("finds nothing wrong with a file of an ordinary size, whatever it is called", () => {
    expect(problemWithChosenFile({ size: 4000 })).toBeNull();
    expect(problemWithChosenFile({ size: IMPORT_MAX_ZIP_BYTES })).toBeNull();
  });

  it("turns away an empty file and one over the limit", () => {
    expect(problemWithChosenFile({ size: 0 })).toMatch(/empty/);
    expect(problemWithChosenFile({ size: IMPORT_MAX_ZIP_BYTES + 1 })).toMatch(/over 20 MB/);
  });
});

describe("detectSource", () => {
  it("tells the four kinds apart by what is in them", () => {
    expect(detectSource(letterboxd)).toBe("letterboxd");
    expect(detectSource(ours)).toBe("halation");
    expect(detectSource(imdb)).toBe("imdb");
    expect(detectSource(plain)).toBe("csv");
  });

  it("knows our JSON file picked on its own, and our zip packed again inside a folder", () => {
    expect(detectSource(strToU8('  {"formatVersion":1}'))).toBe("halation");
    expect(detectSource(makeZip({ [`my-data/${EXPORT_JSON_NAME}`]: "{}" }))).toBe("halation");
  });

  it("has no answer for anything else", () => {
    expect(detectSource(makeZip({ "holiday.txt": "hello" }))).toBeNull();
    expect(detectSource(strToU8("Colour,Size\nred,4\n"))).toBeNull();
    expect(detectSource(strToU8("just some words"))).toBeNull();
    expect(detectSource(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))).toBeNull();
  });
});

describe("readChosenFile", () => {
  it("reads a Letterboxd export the way it always was", () => {
    const read = readChosenFile(letterboxd);
    expect(read.kind).toBe("letterboxd");
    expect(read.whole.films).toEqual([{ title: "Orbit", year: 2019, rating: 4, review: null, undatedReview: null }]);
    expect(read.whole.wanted).toEqual([]);
    expect(read.about).toEqual(["This is an export from Letterboxd."]);
  });

  it("reads our own download from its zip", () => {
    const read = readChosenFile(ours);
    expect(read.kind).toBe("halation");
    expect(read.whole.films).toEqual([
      {
        title: "Orbit",
        year: 2019,
        rating: 4,
        review: "Slow and lovely.",
        known: { tmdbId: 101, title: "Orbit", year: 2019 },
        entries: [{ id: "a", watchedOn: "2026-03-01", rating: 4, text: "Slow and lovely.", onlyMe: true }],
      },
    ]);
  });

  it("reads an IMDb ratings file and a plain CSV file", () => {
    expect(readChosenFile(imdb)).toMatchObject({ kind: "imdb", whole: { films: [{ title: "Orbit", rating: 4, imdbId: "tt9000001" }] } });
    expect(readChosenFile(plain)).toMatchObject({ kind: "csv", whole: { films: [{ title: "Orbit", year: 2019, rating: 4 }] } });
  });

  it("gives one clear message, naming what is accepted, for a file it cannot place", () => {
    for (const bytes of [makeZip({ "holiday.txt": "hello" }), strToU8("Colour,Size\nred,4\n"), new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9])]) {
      expect(() => readChosenFile(bytes)).toThrow(ImportError);
      expect(() => readChosenFile(bytes)).toThrow(NOT_RECOGNISED);
    }
    expect(NOT_RECOGNISED).toMatch(/Letterboxd.*IMDb.*download.*CSV/);
  });

  it("refuses bytes over the limit without reading them", () => {
    expect(() => readChosenFile(new Uint8Array(IMPORT_MAX_ZIP_BYTES + 1))).toThrow(/over 20 MB/);
  });
});

describe("readPicked", () => {
  /** A chosen or dropped file, as the browser hands it over. */
  const pick = (path: string, bytes: Uint8Array) => ({
    path,
    file: { size: bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer },
  });
  const LB_RATINGS = strToU8("Date,Name,Year,Letterboxd URI,Rating\n2026-01-01,Orbit,2019,,4\n");
  const LB_SAVED = strToU8("Date,Name,Year,Letterboxd URI\n2026-01-01,Low Tide,2001,\n");

  it("reads a zip by what is in it: a Letterboxd export with its saved films, or our own download", async () => {
    const zip = makeZip({
      "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-01,Orbit,2019,,4\n",
      "watchlist.csv": "Date,Name,Year,Letterboxd URI\n2026-01-01,Low Tide,2001,\n",
    });
    const read = await readPicked([pick("letterboxd-someone.zip", zip)]);
    expect(read.kind).toBe("letterboxd");
    expect(read.whole.films).toHaveLength(1);
    expect(read.whole.wanted).toEqual([{ title: "Low Tide", year: 2001 }]);

    expect((await readPicked([pick("halation-data.zip", ours)])).kind).toBe("halation");
  });

  it("sends loose files with a Letterboxd export's names down the Letterboxd path, not the plain CSV one", async () => {
    const one = await readPicked([pick("ratings.csv", LB_RATINGS)]);
    expect(one.kind).toBe("letterboxd");
    expect(one.about).toEqual(["This is an export from Letterboxd."]);

    const several = await readPicked([pick("ratings.csv", LB_RATINGS), pick("watchlist.csv", LB_SAVED), pick("notes.txt", strToU8("hello"))]);
    expect(several.kind).toBe("letterboxd");
    expect(several.whole.wanted).toHaveLength(1);

    expect((await readPicked([pick("watchlist.csv", LB_SAVED)])).whole.wanted).toHaveLength(1);
  });

  it("knows an IMDb file even though IMDb also calls it ratings.csv", async () => {
    const read = await readPicked([pick("ratings.csv", imdb)]);
    expect(read.kind).toBe("imdb");
    expect(read.whole.films[0].imdbId).toBe("tt9000001");
  });

  it("reads a single plain CSV, our JSON file on its own, and our unzipped folder", async () => {
    expect((await readPicked([pick("my films.csv", plain)])).kind).toBe("csv");
    const json = strToU8(JSON.stringify({ formatVersion: 1, logs: [{ title: "Orbit", tmdbId: 101, watchedOn: "2026-03-01" }] }));
    expect((await readPicked([pick("anything.json", json)])).kind).toBe("halation");
    expect((await readPicked([pick("logs.csv", plain), pick(EXPORT_JSON_NAME, json)])).kind).toBe("halation");
  });

  it("gives the one message when nothing chosen can be used", async () => {
    await expect(readPicked([])).rejects.toThrow(NOT_RECOGNISED);
    await expect(readPicked([pick("holiday.zip", makeZip({ "holiday.txt": "hello" }))])).rejects.toThrow(NOT_RECOGNISED);
    await expect(readPicked([pick("photo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]))])).rejects.toThrow(NOT_RECOGNISED);
  });

  it("turns away a file over the limit before reading it", async () => {
    const huge = { path: "big.csv", file: { size: IMPORT_MAX_ZIP_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(0) } };
    await expect(readPicked([huge])).rejects.toThrow(/over 20 MB/);
  });
});

describe("decodeText", () => {
  it("reads UTF-8, and falls back to Windows-1252 for bytes that are not", () => {
    expect(decodeText(strToU8("Amélie"))).toBe("Amélie");
    expect(decodeText(new Uint8Array([0x41, 0x6d, 0xe9, 0x6c, 0x69, 0x65]))).toBe("Amélie");
  });
});

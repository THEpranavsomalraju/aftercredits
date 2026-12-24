import { describe, expect, it } from "vitest";
import { EXPORT_FILE_TITLE_MAX_CHARS, EXPORT_FORMAT_VERSION, EXPORT_JSON_NAME } from "@/lib/config";
import type { MyLog } from "@/lib/logs/mine";
import { toCatalogue } from "@/lib/logs/view";
import { parseCsv, parseCsvRecords } from "@/lib/letterboxd/csv";
import type { FilmList } from "@/lib/lists/model";
import type { SavedFilm } from "@/lib/saved/model";
import {
  buildExportFiles,
  exportJson,
  exportZipName,
  fileSlug,
  listsCsv,
  logsCsv,
  LOGS_CSV_HEADER,
  readmeText,
  reviewFiles,
  toExportLogs,
  wantToWatchCsv,
  type ExportLog,
} from "./build";
import { isSafeZipPath } from "./zip";

// Made-up films and logs.
const catalogue = toCatalogue(
  [
    { id: "orbit", tmdbId: 101, title: "Orbit", year: 2024, director: "Ana Reyes and Sam Okafor", directorNames: ["Ana Reyes", "Sam Okafor"], runtime: 100, genre: "Drama", accent: "#f78fb3" },
    { id: "bus", title: "The Last Bus, Again", year: 1999, director: "Ana Reyes", runtime: 100, genre: "Drama", accent: "#f78fb3" },
  ],
  false,
);
const MADE = "2026-01-01T10:00:00.000Z";
const orbit = { filmId: "orbit", title: "Orbit as logged" };
const bus = { filmId: "bus", title: "The Last Bus, Again" };

const logs: MyLog[] = [
  { id: "a", film: bus, rating: 4, watchedOn: "2025-11-02", text: "Short note.", loggedAt: MADE, tags: ["rain", "late show"] },
  {
    id: "b",
    film: orbit,
    rating: 4.5,
    watchedOn: "2025-12-19",
    text: 'She says "wait", then\nnothing.',
    howWatched: "70mm",
    cut: "directors",
    onlyMe: true,
    spoilers: true,
    unpublished: true,
    loggedAt: MADE,
  },
  { id: "c", film: orbit, watchedOn: "2025-10-01", text: "", didNotFinish: true, spoilers: true, unpublished: true, loggedAt: MADE },
];

const exported = toExportLogs(logs, catalogue);

function log(more: Partial<ExportLog>): ExportLog {
  return {
    id: "x",
    filmId: "x",
    title: "Orbit",
    year: 2024,
    directors: [],
    watchedOn: "2025-12-19",
    text: "Words.",
    didNotFinish: false,
    onlyMe: false,
    spoilers: false,
    rewatch: false,
    tags: [],
    unpublished: false,
    ...more,
  };
}

describe("toExportLogs", () => {
  it("puts the newest first and the film's details beside each log", () => {
    expect(exported.map((one) => one.id)).toEqual(["b", "a", "c"]);
    expect(exported[0]).toMatchObject({ title: "Orbit", year: 2024, tmdbId: 101, directors: ["Ana Reyes", "Sam Okafor"] });
    expect(exported[1]).toMatchObject({ title: "The Last Bus, Again", directors: ["Ana Reyes"], tmdbId: undefined });
  });

  it("keeps private logs, and what the CSV cannot hold", () => {
    expect(exported[0]).toMatchObject({ onlyMe: true, howWatched: "70mm", cut: "directors", spoilers: true });
    expect(exported[2]).toMatchObject({ didNotFinish: true, rating: undefined });
  });

  it("writes every choice as yes or no", () => {
    expect(exported[1]).toMatchObject({ didNotFinish: false, onlyMe: false, spoilers: false });
  });

  it("drops the spoiler mark when nothing was written", () => {
    expect(exported[2].spoilers).toBe(false);
  });

  it("uses what the log itself carries for a film that is not in the catalogue", () => {
    const poster = "https://image.tmdb.org/t/p/w500/made-up.jpg";
    const [own] = toExportLogs(
      [{ id: "z", film: { filmId: "tmdb-9", tmdbId: 9, title: "Nine Pears", year: 1961, director: "Lena Okafor", poster }, rating: 3, text: "", loggedAt: MADE }],
      catalogue,
    );
    expect(own).toMatchObject({ id: "z", filmId: "tmdb-9", tmdbId: 9, title: "Nine Pears", year: 1961, directors: ["Lena Okafor"], poster });
  });

  it("writes a log with no watch date with an empty day", () => {
    const [undated] = toExportLogs([{ id: "z", film: bus, rating: 3, text: "", loggedAt: MADE }], catalogue);
    expect(undated.watchedOn).toBe("");
  });

  it("keeps the tags, the moment the log was made, and whether the words are kept private", () => {
    expect(exported[1]).toMatchObject({ tags: ["rain", "late show"], loggedAt: MADE, unpublished: false });
    expect(exported[0].unpublished).toBe(true);
    // The mark is about the words, so a log with nothing written does not carry it.
    expect(exported[2].unpublished).toBe(false);
  });

  it("carries a rewatch mark only when the log itself has one, so a log comes back as it went out", () => {
    expect(exported.map((one) => one.rewatch)).toEqual([false, false, false]);
    const [said] = toExportLogs([{ id: "z", film: bus, watchedOn: "2025-01-01", text: "", rewatch: true, loggedAt: MADE }], catalogue);
    expect(said.rewatch).toBe(true);
  });
});

describe("logsCsv", () => {
  const records = parseCsvRecords(logsCsv(exported));

  it("starts with the importer's column names", () => {
    expect(parseCsv(logsCsv(exported))[0]).toEqual([...LOGS_CSV_HEADER]);
    expect(LOGS_CSV_HEADER).toEqual(
      expect.arrayContaining(["tmdbID", "Title", "Year", "Directors", "Rating", "WatchedDate", "Rewatch", "Tags", "Review"]),
    );
  });

  it("has one row per log, private ones included", () => {
    expect(records).toHaveLength(3);
    expect(records[0]).toMatchObject({
      tmdbid: "101",
      title: "Orbit",
      year: "2024",
      directors: "Ana Reyes, Sam Okafor",
      rating: "4.5",
      watcheddate: "2025-12-19",
      tags: "",
    });
    expect(records[1].tags).toBe("rain, late show");
  });

  it("keeps commas, quotes and line breaks in one cell", () => {
    expect(records[1].title).toBe("The Last Bus, Again");
    expect(parseCsv(logsCsv(exported))[1][8]).toBe('She says "wait", then\nnothing.');
  });

  it("marks a rewatch when the film has an earlier log", () => {
    expect(records.map((row) => row.rewatch)).toEqual(["true", "false", "false"]);
  });

  it("leaves the rating empty for an unrated film", () => {
    expect(records[2].rating).toBe("");
  });

  it("leaves the TMDB id empty when we have none", () => {
    expect(records[1].tmdbid).toBe("");
  });

  it("stops a title or a review from running as a formula", () => {
    const rows = parseCsv(logsCsv([log({ title: "=cmd|' /C calc'!A0", text: "@SUM(1+1)" })]));
    expect(rows[1][1]).toBe("'=cmd|' /C calc'!A0");
    expect(rows[1][8]).toBe("'@SUM(1+1)");
  });

  it("leaves out a log with no film title", () => {
    expect(parseCsv(logsCsv([log({ title: "" })]))).toHaveLength(1);
  });

  it("is only the header when nothing is logged", () => {
    expect(logsCsv([])).toBe(`${LOGS_CSV_HEADER.join(",")}\r\n`);
  });
});

describe("fileSlug", () => {
  it("keeps only plain letters, digits and dashes", () => {
    expect(fileSlug("Amélie: Part 2")).toBe("amelie-part-2");
    expect(fileSlug("../../etc/passwd")).toBe("etc-passwd");
    expect(fileSlug("C:\\Windows\\x.exe")).toBe("c-windows-x-exe");
  });

  it("falls back when nothing survives", () => {
    expect(fileSlug("東京物語")).toBe("film");
    expect(fileSlug("")).toBe("film");
  });

  it("is cut to the longest allowed, with no dash left at the end", () => {
    const slug = fileSlug(`${"a".repeat(EXPORT_FILE_TITLE_MAX_CHARS - 1)} b c`);
    expect(slug).toBe("a".repeat(EXPORT_FILE_TITLE_MAX_CHARS - 1));
  });
});

describe("reviewFiles", () => {
  const files = reviewFiles(exported);

  it("makes one file for each log with something written", () => {
    expect(Object.keys(files)).toEqual(["reviews/2025-12-19-orbit.txt", "reviews/2025-11-02-the-last-bus-again.txt"]);
  });

  it("says what the log is, then gives the words as written", () => {
    expect(files["reviews/2025-12-19-orbit.txt"]).toBe(
      [
        "Orbit (2024)",
        "Directed by Ana Reyes, Sam Okafor",
        "Watched 2025-12-19",
        "Rating: 4.5 out of 5",
        "On 70mm, director’s cut",
        "Only you can see this",
        "Contains spoilers",
        "",
        'She says "wait", then\nnothing.',
        "",
      ].join("\n"),
    );
  });

  it("does not guard the words against formulas, because this is not a spreadsheet", () => {
    expect(Object.values(reviewFiles([log({ text: "=not a formula" })]))[0]).toContain("\n\n=not a formula\n");
  });

  it("numbers two logs of one film on one day", () => {
    const twice = reviewFiles([log({ id: "1" }), log({ id: "2" }), log({ id: "3" })]);
    expect(Object.keys(twice)).toEqual([
      "reviews/2025-12-19-orbit.txt",
      "reviews/2025-12-19-orbit-2.txt",
      "reviews/2025-12-19-orbit-3.txt",
    ]);
  });

  it("never takes a path from the title or the date", () => {
    const hostile = reviewFiles([log({ title: "../../../home/me/.ssh/key", watchedOn: "../../x" })]);
    expect(Object.keys(hostile)).toEqual(["reviews/undated-home-me-ssh-key.txt"]);
    expect(Object.keys(hostile).every(isSafeZipPath)).toBe(true);
  });
});

const saved: SavedFilm[] = [
  {
    filmId: "tmdb-7",
    savedAt: "2026-01-02T10:00:00.000Z",
    title: "Soon, Maybe",
    inCatalogue: false,
    releaseDate: "2027-03-14",
    tmdbId: 7,
  },
  { filmId: "orbit", savedAt: "2026-01-01T10:00:00.000Z", title: "Orbit", inCatalogue: true, year: 2024, runtime: 118 },
];

const lists: FilmList[] = [
  {
    id: "one",
    name: "Quiet films, loud endings",
    description: "",
    ranked: true,
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-03T10:00:00.000Z",
    entries: [
      { film: { filmId: "orbit", title: "Orbit", inCatalogue: true, year: 2024, tmdbId: 101 }, note: "", addedAt: "2026-01-01T10:00:00.000Z" },
      { film: { filmId: "bus", title: "The Last Bus", inCatalogue: true }, note: "-1 for the ending", addedAt: "2026-01-02T10:00:00.000Z" },
    ],
  },
  { id: "two", name: "Empty", description: "", ranked: false, createdAt: "2026-01-04T10:00:00.000Z", updatedAt: "2026-01-04T10:00:00.000Z", entries: [] },
];

describe("wantToWatchCsv", () => {
  it("has one row per saved film, with empty cells for what is not known", () => {
    expect(parseCsv(wantToWatchCsv(saved))).toEqual([
      ["tmdbID", "Title", "Year", "ReleaseDate", "RuntimeMinutes", "SavedAt"],
      ["7", "Soon, Maybe", "", "2027-03-14", "", "2026-01-02T10:00:00.000Z"],
      ["", "Orbit", "2024", "", "118", "2026-01-01T10:00:00.000Z"],
    ]);
  });
});

describe("listsCsv", () => {
  const rows = parseCsvRecords(listsCsv(lists));

  it("has one row per film per list, with its position from 1", () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ list: "Quiet films, loud endings", ranked: "true", position: "1", title: "Orbit", tmdbid: "101" });
    expect(rows[1]).toMatchObject({ position: "2", title: "The Last Bus", year: "" });
  });

  it("guards a note that a spreadsheet would run", () => {
    expect(rows[1].note).toBe("'-1 for the ending");
  });
});

describe("exportJson", () => {
  const data = { logs: exported, wantToWatch: saved, lists, exportedAt: "2026-12-22T19:30:00.000Z" };
  const read = JSON.parse(exportJson(data));

  it("holds everything, with the fields the CSV cannot", () => {
    expect(read.formatVersion).toBe(EXPORT_FORMAT_VERSION);
    expect(read.exportedAt).toBe("2026-12-22T19:30:00.000Z");
    expect(read.logs).toHaveLength(3);
    expect(read.logs[0]).toMatchObject({ howWatched: "70mm", cut: "directors", didNotFinish: false, onlyMe: true, spoilers: true });
    expect(read.wantToWatch).toEqual(saved);
    expect(read.lists).toEqual(lists);
  });

  it("keeps the words exactly as written", () => {
    expect(read.lists[0].entries[1].note).toBe("-1 for the ending");
    expect(read.logs[0].text).toBe('She says "wait", then\nnothing.');
  });
});

describe("exportZipName", () => {
  it("ends with the day of the download", () => {
    expect(exportZipName(new Date(2026, 11, 22, 19, 30))).toBe("halation-data-2026-12-22.zip");
  });

  it("pads a single-digit month and day with zeros", () => {
    expect(exportZipName(new Date(2027, 0, 5, 9, 0))).toBe("halation-data-2027-01-05.zip");
  });

  it("uses the person's own day, right up to midnight", () => {
    expect(exportZipName(new Date(2026, 11, 22, 0, 0))).toBe("halation-data-2026-12-22.zip");
    expect(exportZipName(new Date(2026, 11, 22, 23, 59))).toBe("halation-data-2026-12-22.zip");
  });
});

describe("buildExportFiles", () => {
  const files = buildExportFiles({ logs: exported, wantToWatch: saved, lists, exportedAt: "2026-12-22T19:30:00.000Z" });

  it("has every file, and only safe paths", () => {
    expect(Object.keys(files).sort()).toEqual(
      [
        "README.txt",
        EXPORT_JSON_NAME,
        "lists.csv",
        "logs.csv",
        "reviews/2025-11-02-the-last-bus-again.txt",
        "reviews/2025-12-19-orbit.txt",
        "want-to-watch.csv",
      ].sort(),
    );
    expect(Object.keys(files).every(isSafeZipPath)).toBe(true);
  });

  it("still has the five main files when there is nothing to download", () => {
    const empty = buildExportFiles({ logs: [], wantToWatch: [], lists: [], exportedAt: "2026-12-22T19:30:00.000Z" });
    expect(Object.keys(empty).sort()).toEqual(["README.txt", EXPORT_JSON_NAME, "lists.csv", "logs.csv", "want-to-watch.csv"].sort());
  });

  it("names every file in the README", () => {
    const readme = readmeText("2026-12-22T19:30:00.000Z");
    for (const name of ["logs.csv", "reviews/", "want-to-watch.csv", "lists.csv", EXPORT_JSON_NAME]) expect(readme).toContain(name);
    expect(files["README.txt"]).toBe(readme);
  });

  it("says in the README where the log came from: this browser, or the account", () => {
    const fromBrowser = readmeText("2026-12-22T19:30:00.000Z");
    expect(fromBrowser).toContain("Your log, Want to watch and your lists come from the browser you downloaded");
    expect(fromBrowser).not.toContain("account");

    const empty = { logs: [], wantToWatch: [], lists: [], exportedAt: "2026-12-22T19:30:00.000Z" };
    const fromAccount = buildExportFiles({ ...empty, logsKeptIn: "account" })["README.txt"];
    expect(fromAccount).toContain("Your log comes from your account. Want to watch and your lists come from");
    expect(fromAccount).not.toContain("Your log, Want to watch");

    const bothFromAccount = buildExportFiles({ ...empty, logsKeptIn: "account", wantToWatchKeptIn: "account" })["README.txt"];
    expect(bothFromAccount).toContain("Your log and Want to watch come from your account. Your lists come from");
    expect(bothFromAccount).not.toContain("Want to watch and your lists come from");

    const listsToo = buildExportFiles({ ...empty, logsKeptIn: "account", listsKeptIn: "account" })["README.txt"];
    expect(listsToo).toContain("Your log and your lists come from your account. Want to watch comes from");
    expect(listsToo).not.toContain("your lists come from\n  the browser");

    const allFromAccount = buildExportFiles({ ...empty, logsKeptIn: "account", wantToWatchKeptIn: "account", listsKeptIn: "account", profilePartsKeptIn: "account" })["README.txt"];
    expect(allFromAccount).toContain("Your log, Want to watch and your lists come from your account.");
    expect(allFromAccount).toContain("Your favourites, double bills and calls come from your account.");
    expect(allFromAccount).not.toContain("browser");
  });

  it("says in the README where the favourites, double bills and calls came from, and that only the JSON file has them", () => {
    const fromBrowser = readmeText("2026-12-22T19:30:00.000Z");
    expect(fromBrowser).toContain("Your favourites, double bills and calls come from the browser you\n  downloaded this in, the only place they're kept.");
    expect(fromBrowser).toContain("Your favourites, your\n  double bills and your calls are in this file and no other.");
    // Each follows whether the copy has a database, whatever keeps the log.
    const mixed = readmeText("2026-12-22T19:30:00.000Z", "account", "account", "account");
    expect(mixed).toContain("Your favourites, double bills and calls come from the browser you");
  });

  it("puts the favourites, the double bills and the record in the JSON file, as they are kept, and empty when there are none", () => {
    const film = { filmId: "tmdb-1398", tmdbId: 1398, title: "Stalker", inCatalogue: true };
    const other = { filmId: "tmdb-593", tmdbId: 593, title: "Solaris", inCatalogue: true };
    const bill = { id: "aaaaaaaa-0000-4000-8000-000000000001", first: film, second: other, line: "Two rooms nobody leaves.", createdAt: "2026-12-01T10:00:00.000Z" };
    const call = { film: { filmId: "tmdb-593", tmdbId: 593, title: "Solaris" }, mine: 4, madeAt: "2026-12-01T10:00:00.000Z" };
    const empty = { logs: [], wantToWatch: [], lists: [], exportedAt: "2026-12-22T19:30:00.000Z" };

    const read = JSON.parse(exportJson({ ...empty, favourites: [film, other], doubleBills: [bill], record: [call] }));
    expect(read.favourites).toEqual([film, other]);
    expect(read.doubleBills).toEqual([bill]);
    expect(read.record).toEqual([call]);
    expect(JSON.parse(exportJson(empty))).toMatchObject({ favourites: [], doubleBills: [], record: [] });
  });
});

describe("the written details of a log", () => {
  it("come through to the download, who they saw it with included", () => {
    const [kept] = toExportLogs(
      [{ id: "x", film: { filmId: "none", title: "None" }, watchedOn: "2026-01-02", text: "", versionNote: "Live score", where: "Prism Cinema", watchedWith: "Maya", loggedAt: MADE }],
      catalogue,
    );
    expect(kept).toMatchObject({ versionNote: "Live score", where: "Prism Cinema", watchedWith: "Maya" });
  });
});

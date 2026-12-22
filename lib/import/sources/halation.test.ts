import { describe, expect, it } from "vitest";
import { APP_NAME, EXPORT_FORMAT_VERSION, LOG_WHERE_MAX_CHARS } from "@/lib/config";
import { exportJson, type ExportLog } from "@/lib/export/build";
import { filmsToKeep } from "@/lib/import/model";
import { ImportError } from "@/lib/letterboxd/parse";
import type { FilmList } from "@/lib/lists/model";
import type { SavedFilm } from "@/lib/saved/model";
import { readHalationJson, withLogDetails } from "./halation";

// Made-up films, logs and lists.
const NOW = "2026-12-22T10:00:00.000Z";

function log(more: Partial<ExportLog>): ExportLog {
  return {
    id: "log-1",
    filmId: "orbit",
    title: "Orbit",
    year: 2019,
    directors: ["Ada Verne"],
    tmdbId: 101,
    watchedOn: "2026-03-01",
    rating: 4,
    text: "",
    didNotFinish: false,
    onlyMe: false,
    spoilers: false,
    ...more,
  };
}

const saved: SavedFilm = { filmId: "tmdb-303", tmdbId: 303, savedAt: NOW, title: "Paper Boats", inCatalogue: false, year: 2018 };
const list: FilmList = {
  id: "noir",
  name: "Noir",
  description: "",
  ranked: true,
  createdAt: NOW,
  updatedAt: NOW,
  entries: [{ film: { filmId: "motel", title: "Motel", inCatalogue: true }, note: "The ending.", addedAt: NOW }],
};

const download = (logs: ExportLog[], wantToWatch: SavedFilm[] = [], lists: FilmList[] = []) =>
  exportJson({ logs, wantToWatch, lists, exportedAt: NOW });

describe("readHalationJson", () => {
  it("reads back what the download wrote: a film that needs no matching, with every detail of its log", () => {
    const read = readHalationJson(
      download([
        log({
          text: "It gives away the twin.",
          howWatched: "70mm",
          cut: "restoration",
          versionNote: "Live score",
          where: "The Rex",
          watchedWith: "Sam",
          didNotFinish: true,
          onlyMe: true,
          spoilers: true,
        }),
      ]),
    );

    expect(read.kind).toBe("halation");
    expect(read.parsed.films).toEqual([
      {
        title: "Orbit",
        year: 2019,
        rating: 4,
        review: "It gives away the twin.",
        known: { tmdbId: 101, title: "Orbit", year: 2019 },
        log: {
          howWatched: "70mm",
          cut: "restoration",
          versionNote: "Live score",
          where: "The Rex",
          watchedWith: "Sam",
          didNotFinish: true,
          onlyMe: true,
          spoilers: true,
        },
      },
    ]);
    expect(read.parsed.diary).toEqual([{ title: "Orbit", year: 2019, watchedOn: "2026-03-01", rewatch: false, rating: 4 }]);
    expect(read.about).toEqual([`This is a ${APP_NAME} download from 22 December 2026.`]);
    expect(read.extras).toBeUndefined();
  });

  it("gives a plain log no details, and a film without a TMDB id no match", () => {
    const read = readHalationJson(download([log({ tmdbId: undefined })]));
    expect(read.parsed.films).toEqual([{ title: "Orbit", year: 2019, rating: 4, review: null }]);
  });

  it("keeps a film once, with its newest log, and counts every viewing", () => {
    const read = readHalationJson(
      download([
        log({ id: "old", watchedOn: "2024-01-01", rating: 2, where: "At home" }),
        log({ id: "new", watchedOn: "2026-03-01", rating: 5, where: "The Rex" }),
      ]),
    );
    expect(read.parsed.films).toHaveLength(1);
    expect(read.parsed.films[0]).toMatchObject({ rating: 5, log: { where: "The Rex" } });
    expect(read.parsed.diary.map((entry) => [entry.watchedOn, entry.rewatch])).toEqual([
      ["2024-01-01", false],
      ["2026-03-01", true],
    ]);
    expect(read.about[1]).toMatch(/2 logs of 1\u00a0film/);
  });

  it("brings Want to watch and lists along, and says so", () => {
    const read = readHalationJson(download([log({})], [saved], [list]));
    expect(read.extras).toEqual({ wantToWatch: [saved], lists: [list] });
    expect(read.about.at(-1)).toBe("It also holds 1\u00a0film you want to watch and 1 list. They come back when you press the button below.");
  });

  it("reads a download with no logs but something else in it", () => {
    const read = readHalationJson(download([], [saved]));
    expect(read.parsed.films).toEqual([]);
    expect(read.extras?.wantToWatch).toEqual([saved]);
  });

  it("never trusts the file: bad entries are dropped one by one and bad details one by one", () => {
    const text = JSON.stringify({
      formatVersion: 1,
      exportedAt: "not a date",
      logs: [
        { title: "Orbit", tmdbId: 101, watchedOn: "2026-03-01", rating: 99, howWatched: "hologram", where: "x".repeat(500), onlyMe: "yes", text: 7 },
        { title: "No Day", tmdbId: 5, watchedOn: "yesterday" },
        { title: "", watchedOn: "2026-03-01" },
        "nonsense",
      ],
      wantToWatch: [saved, { filmId: "", title: "Bad" }, { ...saved, poster: "https://example.test/evil.png", filmId: "x", tmdbId: 9 }],
      lists: [{ ...list, entries: [...list.entries, { film: "<script>" }] }, { id: "../etc", name: "Bad" }],
    });
    const read = readHalationJson(text);

    expect(read.parsed.films).toEqual([
      { title: "Orbit", year: null, rating: null, review: null, known: { tmdbId: 101, title: "Orbit" }, log: { where: "x".repeat(LOG_WHERE_MAX_CHARS) } },
    ]);
    expect(read.parsed.warnings).toEqual(["3 logs could not be read, so they were skipped."]);
    expect(read.extras).toEqual({ wantToWatch: [saved], lists: [list] });
    expect(read.about[0]).toBe(`This is a ${APP_NAME} download.`);
  });

  it("refuses a download from a newer version, in plain words", () => {
    const newer = JSON.stringify({ formatVersion: EXPORT_FORMAT_VERSION + 1, logs: [log({})] });
    expect(() => readHalationJson(newer)).toThrow(ImportError);
    expect(() => readHalationJson(newer)).toThrow(/newer version/);
  });

  it("refuses what is not a download, and one with nothing in it", () => {
    expect(() => readHalationJson("{not json")).toThrow(/could not be read/);
    expect(() => readHalationJson('{"hello":"there"}')).toThrow(/is not a .* download/);
    expect(() => readHalationJson("[]")).toThrow(ImportError);
    expect(() => readHalationJson(download([]))).toThrow(/nothing in it/);
  });
});

describe("withLogDetails", () => {
  it("puts each film's log details on the film that is kept", () => {
    const read = readHalationJson(download([log({ where: "The Rex" }), log({ id: "b", title: "Low Tide", tmdbId: 202, year: 2001 })]));
    const chosen = read.parsed.films.map((film) => film.known ?? null);
    const kept = withLogDetails(filmsToKeep(read.parsed, chosen), read.parsed.films, chosen);
    expect(kept).toEqual([
      { tmdbId: 101, title: "Orbit", year: 2019, rating: 4, watchedOn: "2026-03-01", log: { where: "The Rex" } },
      { tmdbId: 202, title: "Low Tide", year: 2001, rating: 4, watchedOn: "2026-03-01" },
    ]);
  });

  it("hands back the same films when none has details, or none was matched", () => {
    const read = readHalationJson(download([log({ where: "The Rex" })]));
    const none = filmsToKeep(read.parsed, [null]);
    expect(withLogDetails(none, read.parsed.films, [null])).toBe(none);
  });
});

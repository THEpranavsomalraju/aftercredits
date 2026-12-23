import { describe, expect, it } from "vitest";
import { APP_NAME, EXPORT_FORMAT_VERSION, LOG_WHERE_MAX_CHARS, REVIEW_MIN_CHARS } from "@/lib/config";
import { exportJson, toExportLogs, type ExportLog } from "@/lib/export/build";
import { keepWhole, type Everything } from "@/lib/import/whole";
import { ImportError } from "@/lib/letterboxd/parse";
import type { FilmList } from "@/lib/lists/model";
import type { MyLog } from "@/lib/logs/mine";
import { toCatalogue } from "@/lib/logs/view";
import type { SavedFilm } from "@/lib/saved/model";
import { readHalationJson } from "./halation";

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
    rewatch: false,
    tags: [],
    unpublished: false,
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
  it("reads back what the download wrote: a film that needs no matching, with its log as it was", () => {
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
          rewatch: true,
          tags: ["late show", "with Sam"],
          unpublished: true,
          loggedAt: NOW,
          poster: "https://image.tmdb.org/t/p/w500/orbit.jpg",
        }),
      ]),
    );

    expect(read.kind).toBe("halation");
    expect(read.whole.films).toEqual([
      {
        title: "Orbit",
        year: 2019,
        rating: 4,
        review: "It gives away the twin.",
        known: { tmdbId: 101, title: "Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/orbit.jpg" },
        entries: [
          {
            id: "log-1",
            loggedAt: NOW,
            watchedOn: "2026-03-01",
            rating: 4,
            text: "It gives away the twin.",
            howWatched: "70mm",
            cut: "restoration",
            versionNote: "Live score",
            where: "The Rex",
            watchedWith: "Sam",
            didNotFinish: true,
            onlyMe: true,
            spoilers: true,
            unpublished: true,
            rewatch: true,
            tags: ["late show", "with Sam"],
          },
        ],
      },
    ]);
    expect(read.whole.diary).toEqual([{ title: "Orbit", year: 2019, watchedOn: "2026-03-01", rewatch: true, rating: 4 }]);
    expect(read.about).toEqual([`This is a ${APP_NAME} download from 22 December 2026.`]);
    expect(read.extras).toBeUndefined();
  });

  it("gives a plain log nothing it did not have, and a film without a TMDB id no match", () => {
    const read = readHalationJson(download([log({ tmdbId: undefined })]));
    expect(read.whole.films).toEqual([
      { title: "Orbit", year: 2019, rating: 4, review: null, entries: [{ id: "log-1", watchedOn: "2026-03-01", rating: 4, text: "" }] },
    ]);
  });

  it("keeps a film once with every log of it, newest first, and counts every viewing", () => {
    const read = readHalationJson(
      download([
        log({ id: "old", watchedOn: "2024-01-01", rating: 2, where: "At home" }),
        log({ id: "new", watchedOn: "2026-03-01", rating: 5, where: "The Rex", rewatch: true }),
      ]),
    );
    expect(read.whole.films).toHaveLength(1);
    // The film's own rating is its newest log's.
    expect(read.whole.films[0]).toMatchObject({ rating: 5 });
    expect(read.whole.films[0].entries).toEqual([
      { id: "new", watchedOn: "2026-03-01", rating: 5, text: "", where: "The Rex", rewatch: true },
      { id: "old", watchedOn: "2024-01-01", rating: 2, text: "", where: "At home" },
    ]);
    expect(read.whole.diary.map((entry) => [entry.watchedOn, entry.rewatch])).toEqual([
      ["2024-01-01", false],
      ["2026-03-01", true],
    ]);
    expect(read.about[1]).toMatch(/2 logs of 1\u00a0film/);
  });

  it("reads a log with no watch date, which is not in the diary", () => {
    const read = readHalationJson(download([log({ watchedOn: "" })]));
    expect(read.whole.films[0].entries).toEqual([{ id: "log-1", rating: 4, text: "" }]);
    expect(read.whole.diary).toEqual([]);
  });

  it("drops the two marks that are about the words from a log with no words", () => {
    const read = readHalationJson(download([log({ text: "   ", spoilers: true, unpublished: true })]));
    expect(read.whole.films[0].entries).toEqual([{ id: "log-1", watchedOn: "2026-03-01", rating: 4, text: "" }]);
  });

  it("brings Want to watch and lists along", () => {
    const read = readHalationJson(download([log({})], [saved], [list]));
    expect(read.extras).toEqual({ wantToWatch: [saved], lists: [list] });
    // They are films we already know, so they are not among the films to find.
    expect(read.whole).toMatchObject({ wanted: [], lists: [] });
  });

  it("reads a download with no logs but something else in it", () => {
    const read = readHalationJson(download([], [saved]));
    expect(read.whole.films).toEqual([]);
    expect(read.extras?.wantToWatch).toEqual([saved]);
  });

  it("never trusts the file: bad entries are dropped one by one and bad details one by one", () => {
    const text = JSON.stringify({
      formatVersion: 1,
      exportedAt: "not a date",
      logs: [
        {
          title: "Orbit",
          tmdbId: 101,
          watchedOn: "2026-03-01",
          rating: 99,
          howWatched: "hologram",
          where: "x".repeat(500),
          onlyMe: "yes",
          text: 7,
          poster: "https://example.test/evil.png",
          loggedAt: "last week",
          tags: "one",
        },
        { title: "No Day", tmdbId: 5, watchedOn: "yesterday" },
        { title: "", watchedOn: "2026-03-01" },
        "nonsense",
      ],
      wantToWatch: [saved, { filmId: "", title: "Bad" }, { ...saved, poster: "https://example.test/evil.png", filmId: "x", tmdbId: 9 }],
      lists: [{ ...list, entries: [...list.entries, { film: "<script>" }] }, { id: "../etc", name: "Bad" }],
    });
    const read = readHalationJson(text);

    expect(read.whole.films).toEqual([
      {
        title: "Orbit",
        year: null,
        rating: null,
        review: null,
        known: { tmdbId: 101, title: "Orbit" },
        entries: [{ watchedOn: "2026-03-01", text: "", where: "x".repeat(LOG_WHERE_MAX_CHARS) }],
      },
    ]);
    expect(read.whole.warnings).toEqual(["3 logs could not be read, so they were skipped."]);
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

describe("our own download, out and back in", () => {
  const NOTHING: Everything = { logs: [], saved: [], lists: [], trail: { aside: [], imports: [] } };
  const orbit = { filmId: "tmdb-101", tmdbId: 101, title: "Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/orbit.jpg" };
  const tide = { filmId: "tmdb-202", tmdbId: 202, title: "Low Tide", year: 2001 };
  const boats = { filmId: "tmdb-303", tmdbId: 303, title: "Paper Boats", year: 2018 };
  const long = "The lighthouse keeper never speaks, and it is better for it. ".repeat(REVIEW_MIN_CHARS).slice(0, REVIEW_MIN_CHARS + 40);
  // Made in the log window and brought from a file alike. None carries an import in the download.
  const logs: MyLog[] = [
    {
      id: "log-c",
      film: orbit,
      watchedOn: "2026-03-01",
      rating: 5,
      text: long,
      howWatched: "70mm",
      cut: "restoration",
      versionNote: "Live score",
      where: "The Rex",
      watchedWith: "Sam",
      spoilers: true,
      rewatch: true,
      tags: ["late show", "with Sam"],
      loggedAt: "2026-03-01T22:10:00.000Z",
    },
    { id: "log-b", film: orbit, watchedOn: "2024-01-01", rating: 2, text: long, unpublished: true, onlyMe: true, loggedAt: "2024-01-02T09:00:00.000Z" },
    { id: "log-a", film: tide, watchedOn: "2023-05-05", text: "", didNotFinish: true, loggedAt: "2023-05-05T20:00:00.000Z" },
    // No watch date: it came from a ratings file once.
    { id: "log-d", film: boats, rating: 3.5, text: "<i>Short</i> & sweet.", unpublished: true, loggedAt: "2022-02-02T10:00:00.000Z" },
  ];
  const file = download(toExportLogs(logs, toCatalogue([], false)));

  function bringBack(reviews: "private" | "publish", from = file) {
    const read = readHalationJson(from);
    const chosen = read.whole.films.map((film) => film.known ?? null);
    return keepWhole(NOTHING, { whole: read.whole, chosen, skipped: new Set(), reviews }, "back", NOW, () => "never-used");
  }
  const byId = (a: MyLog, b: MyLog) => a.id.localeCompare(b.id);

  it("comes back as it was: ids, when each was logged, what is unpublished, tags, rewatch, private details and poster", () => {
    const { after, summary } = bringBack("private");
    expect([...after.logs].sort(byId)).toEqual([...logs].sort(byId).map((one) => ({ ...one, importId: "back" })));
    expect(summary.films).toMatchObject({ added: 3, logs: 4, published: 1, keptPrivate: 1, notes: 1, alreadyKept: 0, ratingsLeftOut: 0 });
  });

  // SUSPECTED BUG, left for the owner of lib/export/build.ts and lib/import/sources/halation.ts.
  // The download writes `rewatch: true` for a log that is a rewatch only because the film has an
  // earlier log (rewatchIds). Reading it back turns that into the log's own mark, so the log does
  // not come back as it was: it gains `rewatch: true`, and keeps it even if the earlier log is deleted.
  it("does not give a log a rewatch mark of its own when it was only a rewatch because of an earlier log", () => {
    const two: MyLog[] = [
      { id: "first-watch", film: tide, watchedOn: "2023-05-05", text: "", loggedAt: "2023-05-05T20:00:00.000Z" },
      { id: "second-watch", film: tide, watchedOn: "2024-05-05", text: "", loggedAt: "2024-05-05T20:00:00.000Z" },
    ];
    const { after } = bringBack("private", download(toExportLogs(two, toCatalogue([], false))));
    expect([...after.logs].sort(byId)).toEqual(two.map((one) => ({ ...one, importId: "back" })));
  });

  it("ignores the choice for reviews, because each log says for itself", () => {
    expect(bringBack("publish").after.logs).toEqual(bringBack("private").after.logs);
  });

  it("adds nothing the second time, because every log is known by its id", () => {
    const once = bringBack("private");
    const read = readHalationJson(file);
    const chosen = read.whole.films.map((film) => film.known ?? null);
    const twice = keepWhole(once.after, { whole: read.whole, chosen, skipped: new Set() }, "again", NOW, () => "never-used");
    expect(twice.after.logs).toBe(once.after.logs);
    expect(twice.summary.films).toMatchObject({ added: 0, logs: 0, alreadyKept: 4 });
  });
});

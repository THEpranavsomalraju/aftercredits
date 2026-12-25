import { describe, expect, it } from "vitest";
import { LOG_STORED_TEXT_MAX_CHARS, LOG_TAG_MAX_CHARS, LOG_TAGS_MAX, LOGS_MAX } from "@/lib/config";
import {
  addLog,
  addLogs,
  canBePublished,
  countFilms,
  filmIdForTmdb,
  filmKeyOf,
  filmsFromImport,
  isLogFull,
  logsOfFilm,
  newestFirst,
  NO_LOGS,
  parseLogs,
  publishAll,
  rewatchIds,
  setPublished,
  tidyTags,
  filledByImport,
  undoLogs,
  yourRating,
  type LogFilm,
  type LogToAdd,
  type MyLog,
} from "./mine";

// Every film, log and review here is made up.
const NOW = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-23T10:00:00.000Z";

const orbit: LogFilm = { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019 };
const halogen: LogFilm = { filmId: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022 };
const pears: LogFilm = { filmId: "tmdb-3", tmdbId: 3, title: "Nine Pears" };
/** A film from our own catalogue that TMDB does not know. */
const local: LogFilm = { filmId: "paper-boats", title: "Paper Boats", year: 2018 };

/** A review of a few sentences. */
const LONG = "It rains for the whole second act, and I did not mind. ".repeat(6).trim();

/** A log made in the log window: it has no import. */
function log(id: string, film: LogFilm, more: Partial<MyLog> = {}): MyLog {
  return { id, film, watchedOn: "2026-03-01", text: "", loggedAt: NOW, ...more };
}

/** A log on its way in from a file. */
function incoming(film: LogFilm, more: Partial<LogToAdd> = {}): LogToAdd {
  return { film, text: "", ...more };
}

/** Hands out ids in order: "new-1", "new-2". */
function ids() {
  let n = 0;
  return () => `new-${++n}`;
}

/** That many logs, each of its own film, all made in the log window. */
function manyLogs(count: number): MyLog[] {
  return Array.from({ length: count }, (_, n) => log(`own-${n}`, { filmId: `tmdb-${n + 1000}`, tmdbId: n + 1000, title: `Film ${n}` }));
}

describe("filmKeyOf and filmIdForTmdb", () => {
  it("names a film by TMDB's id whenever there is one, and by our own id otherwise", () => {
    expect(filmKeyOf(orbit)).toBe("tmdb:1");
    expect(filmKeyOf({ filmId: "a-quiet-orbit", tmdbId: 1 })).toBe("tmdb:1");
    expect(filmKeyOf(local)).toBe("id:paper-boats");
  });

  it("gives a film with no page the id made from its TMDB id", () => {
    expect(filmIdForTmdb(1)).toBe("tmdb-1");
  });
});

describe("parseLogs", () => {
  const good = log("a", orbit, { rating: 4.5, text: "Slow and sure.", tags: ["cinema"], unpublished: true, importId: "first" });

  it("reads back the logs it is given", () => {
    const logs = [good, log("b", local, { watchedOn: undefined, didNotFinish: true, onlyMe: true, spoilers: true, rewatch: true })];
    expect(parseLogs(JSON.parse(JSON.stringify(logs)))).toEqual(JSON.parse(JSON.stringify(logs)));
  });

  it("gives no logs, as the one empty list, for anything that is not a list or has nothing in it", () => {
    for (const stored of [null, undefined, "[]", 7, { logs: [] }, [], ["nonsense", 4, null]]) {
      expect(parseLogs(stored)).toBe(NO_LOGS);
    }
  });

  it("drops an entry that is not a log on its own, and keeps the rest", () => {
    const stored = [
      good,
      { ...good, id: "no-film", film: undefined },
      { ...good, id: "bad-rating", rating: 4.3 },
      { ...good, id: "bad-day", watchedOn: "1 March" },
      { ...good, id: "bad-moment", loggedAt: "yesterday" },
      { ...good, id: "no-text", text: undefined },
      { ...good, id: "bad-poster", film: { ...orbit, poster: "https://example.test/evil.png" } },
      { ...good, id: "bad-flag", unpublished: "yes" },
      { ...good, id: "" },
      { ...good, id: "too-long", text: "a".repeat(LOG_STORED_TEXT_MAX_CHARS + 1) },
      { ...good, id: "too-many-tags", tags: Array.from({ length: LOG_TAGS_MAX + 1 }, (_, n) => `tag ${n}`) },
      "nonsense",
      log("b", halogen),
    ];
    expect(parseLogs(stored).map((one) => one.id)).toEqual(["a", "b"]);
  });

  it("keeps the first of two logs with the same id", () => {
    expect(parseLogs([good, { ...good, rating: 1 }, log("b", halogen)])).toEqual([good, log("b", halogen)]);
  });

  it("leaves out anything a log does not have", () => {
    expect(parseLogs([{ ...good, extra: "<script>", film: { ...orbit, secret: 1 } }])).toEqual([good]);
  });

  it("keeps markup in the words as the exact characters", () => {
    const text = `<b>Bold</b> & <script>alert("x")</script>\n&amp;`;
    expect(parseLogs([{ ...good, text }])[0].text).toBe(text);
  });

  it("stops at the most logs a log may hold", () => {
    expect(parseLogs(manyLogs(LOGS_MAX + 3))).toHaveLength(LOGS_MAX);
  });
});

describe("isLogFull and addLog", () => {
  it("adds a log at the end", () => {
    const logs = [log("a", orbit)];
    expect(addLog(logs, log("b", halogen))).toEqual([log("a", orbit), log("b", halogen)]);
    expect(logs).toHaveLength(1);
  });

  it("hands back the same list when the id is taken", () => {
    const logs = [log("a", orbit)];
    expect(addLog(logs, log("a", halogen))).toBe(logs);
  });

  it("hands back the same list when the log is full", () => {
    const full = manyLogs(LOGS_MAX);
    expect(isLogFull(full)).toBe(true);
    expect(isLogFull(full.slice(1))).toBe(false);
    expect(addLog(full, log("one-more", orbit))).toBe(full);
    expect(addLog(full.slice(1), log("one-more", orbit))).toHaveLength(LOGS_MAX);
  });
});

describe("addLogs", () => {
  it("adds every log under the import, with a new id and the moment of the import", () => {
    const before = [log("own", local)];
    const result = addLogs(before, [incoming(orbit, { watchedOn: "2025-06-09", rating: 4 }), incoming(halogen, { rating: 2, text: "Too loud.", unpublished: true })], "first", NOW, ids());

    expect(result.added).toEqual([
      { id: "new-1", film: orbit, watchedOn: "2025-06-09", rating: 4, text: "", loggedAt: NOW, importId: "first" },
      { id: "new-2", film: halogen, rating: 2, text: "Too loud.", unpublished: true, loggedAt: NOW, importId: "first" },
    ]);
    expect(result.logs).toEqual([...before, ...result.added]);
    expect(result).toMatchObject({ alreadyHere: 0, noRoom: 0, before: [] });
    // The list it was given is not changed.
    expect(before).toHaveLength(1);
  });

  it("hands back the very same list when nothing was added", () => {
    const before = [log("own", orbit)];
    expect(addLogs(before, [], "first", NOW, ids()).logs).toBe(before);
    expect(addLogs(before, [incoming(orbit)], "first", NOW, ids()).logs).toBe(before);
  });

  it("keeps the id and the moment a log from our own download comes with", () => {
    const result = addLogs([], [incoming(orbit, { id: "log-7", loggedAt: "2024-01-02T09:00:00.000Z", watchedOn: "2024-01-01" })], "back", NOW, ids());
    expect(result.added).toEqual([{ id: "log-7", film: orbit, watchedOn: "2024-01-01", text: "", loggedAt: "2024-01-02T09:00:00.000Z", importId: "back" }]);
  });

  describe("a log that is here already is left exactly as it is", () => {
    it("when it carries an id and a log with that id is here, whatever else differs", () => {
      const before = [log("log-7", orbit, { rating: 5 })];
      const result = addLogs(before, [incoming(halogen, { id: "log-7", watchedOn: "1999-01-01", rating: 1 })], "back", NOW, ids());
      expect(result).toMatchObject({ added: [], alreadyHere: 1, noRoom: 0 });
      expect(result.logs).toBe(before);
    });

    it("when it has a watch date and the same film has a log on that day", () => {
      const mine = log("own", orbit, { watchedOn: "2025-06-09", rating: 5, text: "My own words." });
      const result = addLogs([mine], [incoming(orbit, { watchedOn: "2025-06-09", rating: 1, text: "From the file." })], "first", NOW, ids());
      expect(result).toMatchObject({ added: [], alreadyHere: 1 });
      expect(result.logs[0]).toBe(mine);
    });

    it("knows the same film whether it was logged from its own page or brought by TMDB's id", () => {
      const mine = log("own", { filmId: "a-quiet-orbit", tmdbId: 1, title: "A Quiet Orbit" }, { watchedOn: "2025-06-09" });
      expect(addLogs([mine], [incoming(orbit, { watchedOn: "2025-06-09" })], "first", NOW, ids())).toMatchObject({ added: [], alreadyHere: 1 });
    });

    it("but a log of the same film on another day is new", () => {
      const mine = log("own", orbit, { watchedOn: "2025-06-09" });
      const result = addLogs([mine], [incoming(orbit, { watchedOn: "2025-06-10" }), incoming(halogen, { watchedOn: "2025-06-09" })], "first", NOW, ids());
      expect(result.added.map((one) => [one.film.title, one.watchedOn])).toEqual([
        ["A Quiet Orbit", "2025-06-10"],
        ["Halogen", "2025-06-09"],
      ]);
      expect(result.alreadyHere).toBe(0);
    });

    it("when it has no watch date and the same film has any log at all", () => {
      const dated = [log("own", orbit, { watchedOn: "2025-06-09" })];
      expect(addLogs(dated, [incoming(orbit, { rating: 2 })], "first", NOW, ids())).toMatchObject({ added: [], alreadyHere: 1 });

      const undated = [log("old", orbit, { watchedOn: undefined, importId: "earlier" })];
      const again = addLogs(undated, [incoming(orbit, { rating: 2 })], "first", NOW, ids());
      expect(again).toMatchObject({ added: [], alreadyHere: 1, before: [] });
      expect(again.logs).toBe(undated);
    });

    it("but a log with no watch date of a film with no log is new", () => {
      const result = addLogs([log("own", orbit)], [incoming(halogen, { rating: 2 })], "first", NOW, ids());
      expect(result.added).toEqual([{ id: "new-1", film: halogen, rating: 2, text: "", loggedAt: NOW, importId: "first" }]);
    });
  });

  it("never lets two logs from one file crowd each other out", () => {
    const fromFile = [
      incoming(orbit, { watchedOn: "2025-06-09", rating: 4 }),
      incoming(orbit, { watchedOn: "2024-01-01", rating: 2 }),
      // Writing with no day, next to dated viewings of the same film.
      incoming(orbit, { text: "Thinking back on it." }),
    ];
    const result = addLogs([], fromFile, "first", NOW, ids());
    expect(result.added).toHaveLength(3);
    expect(result.alreadyHere).toBe(0);
  });

  it("adds nothing when the same file is brought twice", () => {
    const fromFile = [incoming(orbit, { watchedOn: "2025-06-09", rating: 4 }), incoming(orbit, { watchedOn: "2024-01-01" }), incoming(halogen, { rating: 3 })];
    const once = addLogs([], fromFile, "first", NOW, ids());
    const twice = addLogs(once.logs, fromFile, "second", LATER, ids());
    expect(twice.logs).toBe(once.logs);
    expect(twice).toMatchObject({ added: [], alreadyHere: 3, noRoom: 0, before: [] });
  });

  describe("a log an earlier file left without a watch date", () => {
    const undated = log("old", orbit, { watchedOn: undefined, rating: 4.5, importId: "earlier", loggedAt: "2026-01-01T00:00:00.000Z" });

    it("takes the date, and what else it lacks, from the first log of the film in a newer file", () => {
      const result = addLogs(
        [undated],
        [incoming(orbit, { watchedOn: "2025-06-09", rating: 1, text: "From the file.", unpublished: true, rewatch: true, tags: ["cinema"] })],
        "second",
        NOW,
        ids(),
      );
      expect(result.logs).toEqual([
        {
          // Its own id, moment, import and rating stay.
          id: "old",
          film: orbit,
          rating: 4.5,
          loggedAt: "2026-01-01T00:00:00.000Z",
          importId: "earlier",
          // It had no words, so it takes the file's, with whether they are published.
          text: "From the file.",
          unpublished: true,
          watchedOn: "2025-06-09",
          rewatch: true,
          tags: ["cinema"],
        },
      ]);
      expect(result).toMatchObject({ added: [], alreadyHere: 0, noRoom: 0 });
      // The log as it was, so this can be taken back.
      expect(result.before).toEqual([undated]);
      expect(result.before[0]).toBe(undated);
    });

    it("keeps its own words, and whether they are published, when it has some", () => {
      const written = { ...undated, text: "My own words." };
      const result = addLogs([written], [incoming(orbit, { watchedOn: "2025-06-09", text: "From the file.", unpublished: true })], "second", NOW, ids());
      expect(result.logs[0]).toMatchObject({ text: "My own words.", watchedOn: "2025-06-09" });
      expect(result.logs[0].unpublished).toBeUndefined();

      const kept = { ...undated, text: "My own words.", unpublished: true as const };
      expect(addLogs([kept], [incoming(orbit, { watchedOn: "2025-06-09", text: LONG })], "second", NOW, ids()).logs[0]).toMatchObject({ text: "My own words.", unpublished: true });
    });

    it("is filled by the first dated log only: the film's other viewings are added", () => {
      const result = addLogs([undated], [incoming(orbit, { watchedOn: "2025-06-09" }), incoming(orbit, { watchedOn: "2024-01-01", rating: 2 })], "second", NOW, ids());
      expect(result.logs.map((one) => [one.id, one.watchedOn, one.rating, one.importId])).toEqual([
        ["old", "2025-06-09", 4.5, "earlier"],
        ["new-1", "2024-01-01", 2, "second"],
      ]);
      expect(result.before).toEqual([undated]);
    });

    it("counts a second log of the day it was just given as here already", () => {
      const result = addLogs([undated], [incoming(orbit, { watchedOn: "2025-06-09" }), incoming(orbit, { watchedOn: "2025-06-09", rating: 1 })], "second", NOW, ids());
      expect(result.logs).toHaveLength(1);
      expect(result).toMatchObject({ added: [], alreadyHere: 1 });
    });

    it("is not filled when the person made it themself: it has no import", () => {
      const own = log("own", orbit, { watchedOn: undefined, rating: 3 });
      const result = addLogs([own], [incoming(orbit, { watchedOn: "2025-06-09", rating: 1 })], "second", NOW, ids());
      expect(result.logs[0]).toBe(own);
      expect(result.added.map((one) => one.watchedOn)).toEqual(["2025-06-09"]);
      expect(result.before).toEqual([]);
    });

    it("is filled even when the log is full, because nothing is added", () => {
      const full = [undated, ...manyLogs(LOGS_MAX - 1)];
      const result = addLogs(full, [incoming(orbit, { watchedOn: "2025-06-09" }), incoming(halogen)], "second", NOW, ids());
      expect(result.logs).toHaveLength(LOGS_MAX);
      expect(result.logs[0].watchedOn).toBe("2025-06-09");
      expect(result).toMatchObject({ added: [], noRoom: 1 });
    });
  });

  it("stops at the most logs a log may hold, and counts the ones with no room", () => {
    const nearlyFull = manyLogs(LOGS_MAX - 1);
    const result = addLogs(nearlyFull, [incoming(orbit), incoming(halogen), incoming(pears)], "first", NOW, ids());
    expect(result.logs).toHaveLength(LOGS_MAX);
    expect(result.added.map((one) => one.film.title)).toEqual(["A Quiet Orbit"]);
    expect(result).toMatchObject({ alreadyHere: 0, noRoom: 2 });

    const full = addLogs(result.logs, [incoming(halogen)], "second", LATER, ids());
    expect(full.logs).toBe(result.logs);
    expect(full).toMatchObject({ added: [], noRoom: 1 });
  });

  it("counts a log that is here already as that, not as one with no room, when the log is full", () => {
    const full = manyLogs(LOGS_MAX);
    expect(addLogs(full, [incoming(full[0].film, { watchedOn: full[0].watchedOn })], "first", NOW, ids())).toMatchObject({ alreadyHere: 1, noRoom: 0 });
  });
});

describe("addLogs, when a file has two logs of one film on one day", () => {
  // Our own download keeps each log's id, so a double bill of one film on one day is two logs in the file.
  const matinee = incoming(orbit, { id: "matinee", watchedOn: "2026-03-01", rating: 4 });
  const evening = incoming(orbit, { id: "evening", watchedOn: "2026-03-01", rating: 5 });

  it("adds the one that is missing when only the other was kept before, whichever comes first in the file", () => {
    const here = [log("matinee", orbit, { watchedOn: "2026-03-01", rating: 4 })];
    for (const file of [[matinee, evening], [evening, matinee]]) {
      const result = addLogs(here, file, "again", NOW, ids());
      expect(result.added.map((one) => one.id)).toEqual(["evening"]);
      expect(result.alreadyHere).toBe(1);
      expect(result.logs).toHaveLength(2);
    }
  });

  it("adds nothing when both are here, under their own ids or under new ones", () => {
    const own = [log("matinee", orbit, { watchedOn: "2026-03-01" }), log("evening", orbit, { watchedOn: "2026-03-01" })];
    expect(addLogs(own, [matinee, evening], "again", NOW, ids())).toMatchObject({ added: [], alreadyHere: 2 });
    // The account gave them ids of its own, so they are found by film and day: two here stand for the two in the file.
    const renamed = [log("a", orbit, { watchedOn: "2026-03-01" }), log("b", orbit, { watchedOn: "2026-03-01" })];
    const result = addLogs(renamed, [matinee, evening], "again", NOW, ids());
    expect(result).toMatchObject({ added: [], alreadyHere: 2 });
    expect(result.logs).toBe(renamed);
  });

  it("adds one when one is here under another id, and none of it twice when the file comes a third time", () => {
    const here = [log("a", orbit, { watchedOn: "2026-03-01" })];
    const second = addLogs(here, [matinee, evening], "again", NOW, ids());
    expect(second.added).toHaveLength(1);
    expect(addLogs(second.logs, [matinee, evening], "third", NOW, ids())).toMatchObject({ added: [], alreadyHere: 2 });
  });
});

describe("undoLogs", () => {
  const own = log("own", local);
  const earlier = log("e-1", pears, { importId: "earlier" });

  it("removes only what that import added, and leaves a log made in the log window", () => {
    const { logs } = addLogs([own, earlier], [incoming(orbit), incoming(halogen)], "first", NOW, ids());
    expect(logs).toHaveLength(4);
    const undone = undoLogs(logs, "first");
    expect(undone).toEqual([own, earlier]);
    expect(undone[0]).toBe(own);
  });

  it("puts a log the import gave a date back as it was", () => {
    const undated = log("old", orbit, { watchedOn: undefined, rating: 4.5, importId: "earlier" });
    const { logs, before } = addLogs([own, undated], [incoming(orbit, { watchedOn: "2025-06-09", text: "From the file." }), incoming(halogen)], "second", NOW, ids());
    expect(logs[1]).toMatchObject({ watchedOn: "2025-06-09", text: "From the file." });

    expect(undoLogs(logs, "second", before)).toEqual([own, undated]);
  });

  it("leaves a log the import added that was changed since", () => {
    const { logs } = addLogs([own], [incoming(orbit), incoming(halogen)], "first", NOW, ids());
    // The account marks a log that was changed after it was saved.
    const changed = logs.map((one) => (one.film === halogen ? { ...one, rating: 5, edited: true as const } : one));
    expect(undoLogs(changed, "first")).toEqual([own, changed[2]]);
    expect(filmsFromImport(changed, "first")).toBe(1);
  });

  it("puts a filled-in log back only while it still says what the import left", () => {
    const undated = log("old", orbit, { watchedOn: undefined, rating: 4.5, importId: "earlier" });
    const { logs, before, filled } = addLogs([own, undated], [incoming(orbit, { watchedOn: "2025-06-09" })], "second", NOW, ids());
    expect(filled).toEqual([logs[1]]);

    // As the account hands it back: the same words, with its mark and nothing else new.
    const fromAccount = logs.map((one) => (one.id === "old" ? { ...one, edited: true as const, tags: [] } : one));
    expect(undoLogs(fromAccount, "second", before, filled)).toEqual([own, undated]);

    // They rated it again afterwards, so it is theirs now.
    const rated = logs.map((one) => (one.id === "old" ? { ...one, rating: 2 } : one));
    expect(undoLogs(rated, "second", before, filled)).toBe(rated);
    expect(filledByImport(rated, before, filled)).toEqual({ putBack: [], changedSince: [rated[1]] });
  });

  it("is the same done twice as done once", () => {
    const undated = log("old", orbit, { watchedOn: undefined, rating: 4.5, importId: "earlier" });
    const { logs, before, filled } = addLogs([own, undated], [incoming(orbit, { watchedOn: "2025-06-09" }), incoming(halogen)], "second", NOW, ids());
    const once = undoLogs(logs, "second", before, filled);
    expect(undoLogs(once, "second", before, filled)).toBe(once);
  });

  it("hands back the same list when the import has nothing here", () => {
    const logs = [own, earlier];
    expect(undoLogs(logs, "nobody")).toBe(logs);
    expect(undoLogs(logs, "nobody", [log("gone", orbit)])).toBe(logs);
  });

  it("gives the one empty list when nothing is left", () => {
    expect(undoLogs([earlier], "earlier")).toBe(NO_LOGS);
  });
});

describe("countFilms and filmsFromImport", () => {
  const logs = [
    log("a", orbit, { importId: "first" }),
    log("b", orbit, { watchedOn: "2024-01-01", importId: "first" }),
    log("c", { filmId: "a-quiet-orbit", tmdbId: 1, title: "A Quiet Orbit" }),
    log("d", halogen, { importId: "second" }),
    log("e", local),
  ];

  it("counts a film logged more than once, or reached two ways, once", () => {
    expect(countFilms(logs)).toBe(3);
    expect(countFilms([])).toBe(0);
  });

  it("counts the films one import still has logs of", () => {
    expect(filmsFromImport(logs, "first")).toBe(1);
    expect(filmsFromImport(logs, "second")).toBe(1);
    expect(filmsFromImport(logs, "nobody")).toBe(0);
  });
});

describe("newestFirst", () => {
  it("orders by watch date, newest first, with a log that has no watch date last", () => {
    const logs = [log("old", orbit, { watchedOn: "2020-01-01" }), log("none", halogen, { watchedOn: undefined }), log("new", pears, { watchedOn: "2026-01-01" })];
    expect([...logs].sort(newestFirst).map((one) => one.id)).toEqual(["new", "old", "none"]);
  });

  it("breaks a tie by when the log was made, then by title, then by id, so the order never shifts", () => {
    const logs = [
      log("d", pears),
      log("c", halogen),
      log("b", halogen),
      log("a", orbit, { loggedAt: LATER }),
    ];
    const sorted = [...logs].sort(newestFirst).map((one) => one.id);
    expect(sorted).toEqual(["a", "b", "c", "d"]);
    expect([...logs].reverse().sort(newestFirst).map((one) => one.id)).toEqual(sorted);
  });
});

describe("logsOfFilm", () => {
  const logs = [
    log("a", orbit, { watchedOn: "2024-01-01" }),
    log("b", halogen),
    log("c", { filmId: "a-quiet-orbit", tmdbId: 1, title: "A Quiet Orbit" }, { watchedOn: "2026-01-01" }),
    log("d", { filmId: "a-quiet-orbit", title: "A Quiet Orbit" }, { watchedOn: "2025-01-01" }),
    log("e", local),
  ];

  it("finds every log of a film, by TMDB's id or by our own, newest first", () => {
    expect(logsOfFilm(logs, { filmId: "a-quiet-orbit", tmdbId: 1 }).map((one) => one.id)).toEqual(["c", "d", "a"]);
    expect(logsOfFilm(logs, { filmId: "tmdb-1", tmdbId: 1 }).map((one) => one.id)).toEqual(["c", "a"]);
    expect(logsOfFilm(logs, { filmId: "paper-boats" }).map((one) => one.id)).toEqual(["e"]);
  });

  it("finds none for a film that was never logged", () => {
    expect(logsOfFilm(logs, { filmId: "tmdb-9", tmdbId: 9 })).toEqual([]);
  });
});

describe("yourRating", () => {
  const rated = (id: string, rating: number | undefined, watchedOn: string | undefined, importId?: string) =>
    log(id, orbit, { rating, watchedOn, ...(importId && { importId }) });
  const rating = (logs: MyLog[]) => yourRating(logsOfFilm(logs, orbit));

  it("is null when no log of the film has a rating", () => {
    expect(rating([])).toBeNull();
    expect(rating([rated("a", undefined, "2026-01-01"), rated("b", undefined, undefined, "first")])).toBeNull();
  });

  it("is the newest rated log's rating", () => {
    expect(rating([rated("a", 2, "2024-01-01"), rated("b", 4.5, "2026-01-01"), rated("c", undefined, "2026-06-01")])).toBe(4.5);
    expect(rating([rated("a", 2, "2024-01-01", "first"), rated("b", 4.5, "2026-01-01", "first")])).toBe(4.5);
  });

  it("the merge rule: a rating made here beats one that came in a file, even a newer one", () => {
    expect(rating([rated("here", 2, "2024-01-01"), rated("file", 5, "2026-01-01", "first")])).toBe(2);
    expect(rating([rated("here-old", 1, "2023-01-01"), rated("here-new", 3, "2024-01-01"), rated("file", 5, "2026-01-01", "first")])).toBe(3);
  });

  it("falls back to the file's rating when the log made here has none", () => {
    expect(rating([rated("here", undefined, "2026-06-01"), rated("file", 5, "2026-01-01", "first")])).toBe(5);
  });
});

describe("rewatchIds", () => {
  it("marks every log of a film but its earliest", () => {
    const logs = [log("third", orbit, { watchedOn: "2026-01-01" }), log("first", orbit, { watchedOn: "2024-01-01" }), log("second", orbit, { watchedOn: "2025-01-01" }), log("other", halogen)];
    expect([...rewatchIds(logs)].sort()).toEqual(["second", "third"]);
  });

  it("marks a log its file called a rewatch, even when it is the only one here", () => {
    expect([...rewatchIds([log("a", orbit, { rewatch: true }), log("b", halogen)])]).toEqual(["a"]);
  });

  it("counts a log with no date as earlier than any day", () => {
    const logs = [log("dated", orbit, { watchedOn: "1999-01-01" }), log("undated", orbit, { watchedOn: undefined })];
    expect([...rewatchIds(logs)]).toEqual(["dated"]);
  });

  it("does not call two logs with no date, or two on the same day, rewatches of each other", () => {
    expect(rewatchIds([log("a", orbit, { watchedOn: undefined }), log("b", orbit, { watchedOn: undefined })]).size).toBe(0);
    expect(rewatchIds([log("a", orbit), log("b", orbit)]).size).toBe(0);
  });

  it("knows the same film reached two ways", () => {
    const logs = [log("a", { filmId: "a-quiet-orbit", tmdbId: 1, title: "A Quiet Orbit" }, { watchedOn: "2024-01-01" }), log("b", orbit, { watchedOn: "2026-01-01" })];
    expect([...rewatchIds(logs)]).toEqual(["b"]);
  });

  it("has none for no logs", () => {
    expect(rewatchIds([]).size).toBe(0);
  });
});

describe("tidyTags", () => {
  it("trims each tag and drops the empty ones", () => {
    expect(tidyTags(["  cinema ", "", "   ", "with Sam"])).toEqual(["cinema", "with Sam"]);
  });

  it("keeps a tag once, whatever its capitals, as it was first written", () => {
    expect(tidyTags(["Cinema", "cinema", "CINEMA ", "70mm"])).toEqual(["Cinema", "70mm"]);
  });

  it("cuts a tag at its limit, and keeps no more tags than a log may have", () => {
    expect(tidyTags(["a".repeat(LOG_TAG_MAX_CHARS + 9)])).toEqual(["a".repeat(LOG_TAG_MAX_CHARS)]);
    const many = Array.from({ length: LOG_TAGS_MAX + 5 }, (_, n) => `tag ${n}`);
    expect(tidyTags(many)).toEqual(many.slice(0, LOG_TAGS_MAX));
  });

  it("keeps markup as plain characters", () => {
    expect(tidyTags(["<b>bold</b>"])).toEqual(["<b>bold</b>"]);
  });

  it("gives none for none", () => {
    expect(tidyTags([])).toEqual([]);
  });
});

describe("canBePublished", () => {
  it("is true only for words that are kept unpublished, on a log others can see", () => {
    expect(canBePublished({ text: LONG, unpublished: true })).toBe(true);
    expect(canBePublished({ text: LONG })).toBe(false);
    expect(canBePublished({ text: "", unpublished: true })).toBe(false);
    expect(canBePublished({ text: "  \n ", unpublished: true })).toBe(false);
    expect(canBePublished({ text: LONG, unpublished: true, onlyMe: true })).toBe(false);
  });

  it("takes words of any length", () => {
    expect(canBePublished({ text: "Short.", unpublished: true })).toBe(true);
    expect(canBePublished({ text: "a", unpublished: true })).toBe(true);
  });
});

describe("setPublished", () => {
  const kept = log("a", orbit, { text: LONG, unpublished: true, importId: "first" });
  const logs = [kept, log("b", halogen, { text: LONG })];

  it("publishes one log's words by taking the mark off, and changes no other log", () => {
    const after = setPublished(logs, "a", true);
    expect(after[0]).toEqual({ ...log("a", orbit, { text: LONG, importId: "first" }) });
    expect("unpublished" in after[0]).toBe(false);
    expect(after[1]).toBe(logs[1]);
    expect(logs[0]).toBe(kept);
  });

  it("keeps one log's words private again", () => {
    const after = setPublished(logs, "b", false);
    expect(after[1]).toEqual({ ...logs[1], unpublished: true });
    expect(after[0]).toBe(kept);
  });

  it("hands back the same list when nothing changes", () => {
    expect(setPublished(logs, "a", false)).toBe(logs);
    expect(setPublished(logs, "b", true)).toBe(logs);
    expect(setPublished(logs, "nobody", true)).toBe(logs);
  });
});

describe("publishAll", () => {
  it("publishes every review that can be, long or short, and leaves private logs as they are", () => {
    const logs = [
      log("long", orbit, { text: LONG, unpublished: true }),
      log("short", halogen, { text: "Short.", unpublished: true }),
      log("private", pears, { text: LONG, unpublished: true, onlyMe: true }),
      log("already", local, { text: LONG }),
    ];
    const after = publishAll(logs);
    expect(after.map((one) => [one.id, one.unpublished])).toEqual([
      ["long", undefined],
      ["short", undefined],
      ["private", true],
      ["already", undefined],
    ]);
    expect(after[2]).toBe(logs[2]);
    expect(after[3]).toBe(logs[3]);
    expect(after.some(canBePublished)).toBe(false);
  });

  it("hands back the same list when there is nothing to publish", () => {
    const logs = [log("private", halogen, { text: "Short.", unpublished: true, onlyMe: true }), log("b", orbit)];
    expect(publishAll(logs)).toBe(logs);
    expect(publishAll(NO_LOGS)).toBe(NO_LOGS);
  });
});

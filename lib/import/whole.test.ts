import { describe, expect, it } from "vitest";
import { LIST_FILMS_MAX, LISTS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { addFilm, createList, findList, type FilmList } from "@/lib/lists/model";
import type { MyLog } from "@/lib/logs/mine";
import { addSaved, type FilmToSave, type SavedFilm } from "@/lib/saved/model";
import { filmsToMatch, type WholeExport } from "./files";
import type { MatchedFilm } from "./match";
import type { ReviewChoice } from "./model";
import { parseTrail } from "./trail";
import { dismissAside, findAside, keepWhole, latestWholeImport, recordFromAccount, toSavedFilm, undoWhole, UNNAMED_LIST, withRecord, type Choice, type Everything } from "./whole";

// Every film, list and review here is made up.
const NOW = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-23T10:00:00.000Z";
const NOTHING: Everything = { logs: [], saved: [], lists: [], trail: { aside: [], imports: [] } };

// TMDB's side: what each title was matched to. A title that is not here was not found.
const TMDB: Record<string, MatchedFilm> = {
  "A Quiet Orbit": { tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" },
  Halogen: { tmdbId: 2, title: "Halogen", year: 2022 },
  "Nine Pears": { tmdbId: 3, title: "Nine Pears", year: 1987 },
  "Salt Road": { tmdbId: 4, title: "Salt Road", year: 2001 },
};
const LOST: MatchedFilm = { tmdbId: 9, title: "The Lost Reel", year: 1971 };

const EXPORT: WholeExport = {
  films: [
    { title: "A Quiet Orbit", year: 2019, rating: 4.5, review: null },
    { title: "Halogen", year: 2022, rating: 3, review: "Bright and loud." },
    { title: "The Lost Reel", year: 1970, rating: 5, review: "Found it in a drawer." },
  ],
  diary: [{ title: "The Lost Reel", year: 1970, watchedOn: "2025-06-09", rewatch: false, rating: 5 }],
  warnings: [],
  // Halogen is logged, so it must not land in Want to watch.
  wanted: [
    { title: "Nine Pears", year: 1987 },
    { title: "Halogen", year: 2022 },
    { title: "Unknown Harbour", year: 1999 },
  ],
  lists: [
    {
      name: "Rewatch",
      description: "Ones worth a second look",
      url: "https://boxd.it/list1",
      films: [
        { title: "Salt Road", year: 2001, note: "The storm" },
        { title: "The Lost Reel", year: 1970, note: "Rare" },
        { title: "A Quiet Orbit", year: 2019, note: "" },
      ],
    },
  ],
};

/** The choice a person makes by pressing the button straight away: nothing fixed, nothing skipped. */
function choiceFor(whole: Choice["whole"], skipTitles: string[] = [], reviews?: ReviewChoice): Choice {
  const all = filmsToMatch(whole);
  return {
    whole,
    chosen: all.map((film) => TMDB[film.title] ?? null),
    skipped: new Set(all.flatMap((film, index) => (skipTitles.includes(film.title) ? [index] : []))),
    ...(reviews && { reviews }),
  };
}

/** Hands out ids in order, for new logs and new lists alike: "id-1", "id-2". */
function ids(start = "id") {
  let n = 0;
  return () => `${start}-${++n}`;
}

// The two films of EXPORT that are found become logs "id-1" and "id-2", so its list is "id-3".
const first = () => keepWhole(NOTHING, choiceFor(EXPORT), "first", NOW, ids());

const mine: FilmToSave = { filmId: "my-own-film", title: "My Own Film", inCatalogue: true };

/** A log made in the log window: it carries no import. */
const ownLog: MyLog = {
  id: "own-1",
  film: { filmId: "my-own-film", title: "My Own Film" },
  rating: 4,
  watchedOn: "2026-12-01",
  text: "",
  loggedAt: "2026-12-01T20:00:00.000Z",
};

/** A review of a few sentences. */
const LONG = "The harbour at night, again and again. ".repeat(6).trim();

const NO_FILMS = { added: 0, logs: 0, published: 0, keptPrivate: 0, updated: 0, alreadyKept: 0, noRoom: 0, ratingsLeftOut: 0, skipped: 0 };

/** An export with nothing but logged films and their diary. */
const onlyFilms = (films: WholeExport["films"], diary: WholeExport["diary"] = []): WholeExport => ({ films, diary, warnings: [], wanted: [], lists: [] });

describe("keepWhole", () => {
  it("makes the films logs, fills Want to watch, makes the lists, and sets aside what was not found", () => {
    const { after, summary } = first();

    expect(summary).toEqual({
      films: { ...NO_FILMS, added: 2, logs: 2, keptPrivate: 1 },
      want: { added: 1, alreadySaved: 0, alreadyLogged: 1, noRoom: 0 },
      lists: { added: 1, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 },
      aside: { added: 2, noRoom: 0 },
    });
    // A film with no dated viewing becomes one log without a date. Nothing marks it as brought over but its import.
    expect(after.logs).toEqual([
      {
        id: "id-1",
        film: { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" },
        rating: 4.5,
        text: "",
        loggedAt: NOW,
        importId: "first",
      },
      {
        id: "id-2",
        film: { filmId: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022 },
        rating: 3,
        text: "Bright and loud.",
        unpublished: true,
        loggedAt: NOW,
        importId: "first",
      },
    ]);
    expect(after.saved).toEqual([{ ...toSavedFilm(TMDB["Nine Pears"]), savedAt: NOW }]);

    expect(after.lists).toHaveLength(1);
    expect(after.lists[0]).toMatchObject({ id: "id-3", name: "Rewatch", description: "Ones worth a second look", ranked: false });
    expect(after.lists[0].entries.map((entry) => [entry.film.title, entry.note])).toEqual([
      ["Salt Road", "The storm"],
      ["A Quiet Orbit", ""],
    ]);
  });

  it("makes every entry of a film in the file its own log, each with its own day, rating, words, rewatch mark and tags", () => {
    const whole = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: 4, review: "Louder still.", undatedReview: null }],
      [
        { title: "Halogen", year: 2022, watchedOn: "2024-03-01", rewatch: false, rating: 2, review: "Too loud.", tags: ["cinema"] },
        { title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: true, rating: null },
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: true, rating: 4, review: "Louder still.", tags: ["at home", "with Sam"] },
      ],
    );
    const { after, summary } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());

    expect(summary.films).toEqual({ ...NO_FILMS, added: 1, logs: 3, keptPrivate: 2 });
    expect(after.logs.map(({ id, watchedOn, rating, text, rewatch, tags }) => ({ id, watchedOn, rating, text, rewatch, tags }))).toEqual([
      { id: "id-1", watchedOn: "2026-03-01", rating: 4, text: "Louder still.", rewatch: true, tags: ["at home", "with Sam"] },
      { id: "id-2", watchedOn: "2025-03-01", rating: undefined, text: "", rewatch: true, tags: undefined },
      { id: "id-3", watchedOn: "2024-03-01", rating: 2, text: "Too loud.", rewatch: undefined, tags: ["cinema"] },
    ]);
    expect(after.logs.every((log) => log.film.tmdbId === 2 && log.importId === "first" && log.loggedAt === NOW)).toBe(true);
  });

  it("never replaces an entry's own rating with the film's, and counts the film's rating as left out", () => {
    const whole = onlyFilms(
      [
        { title: "Halogen", year: 2022, rating: 5, review: null, undatedReview: null },
        { title: "Salt Road", year: 2001, rating: 4, review: null, undatedReview: null },
      ],
      [
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: false, rating: 2 },
        // This viewing has no rating of its own, so the film's rating is its rating.
        { title: "Salt Road", year: 2001, watchedOn: "2026-03-02", rewatch: false, rating: null },
      ],
    );
    const { after, summary } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());

    expect(after.logs.map((log) => [log.film.title, log.rating])).toEqual([
      ["Halogen", 2],
      ["Salt Road", 4],
    ]);
    expect(summary.films).toMatchObject({ logs: 2, ratingsLeftOut: 1 });
  });

  it("puts each review on its own entry in full, and keeps markup in a review as the exact characters", () => {
    const markup = `<b>Bold</b> & <script>alert("x")</script>\n\n  <img src=x onerror=alert(1)> &amp; "quotes" ${LONG}`;
    const whole = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: null, review: markup, undatedReview: null }],
      [
        { title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: false, rating: null, review: LONG },
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: true, rating: null, review: markup },
      ],
    );
    const { after } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());

    expect(after.logs.map((log) => [log.watchedOn, log.text])).toEqual([
      ["2026-03-01", markup],
      ["2025-03-01", LONG],
    ]);
    expect(after.logs[0].text).toHaveLength(markup.length);
  });

  it("keeps a review with no watch date too: on the newest entry without words, or as one more log", () => {
    const loose = "Written long after, on no day in particular.";
    const withRoom = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: null, review: loose, undatedReview: loose }],
      [{ title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: false, rating: null }],
    );
    expect(keepWhole(NOTHING, choiceFor(withRoom), "first", NOW, ids()).after.logs.map((log) => [log.watchedOn, log.text])).toEqual([["2026-03-01", loose]]);

    const noRoom = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: null, review: "Too loud.", undatedReview: loose }],
      [{ title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: false, rating: null, review: "Too loud." }],
    );
    expect(keepWhole(NOTHING, choiceFor(noRoom), "first", NOW, ids()).after.logs.map((log) => [log.watchedOn, log.text])).toEqual([
      ["2026-03-01", "Too loud."],
      [undefined, loose],
    ]);
  });

  describe("the choice for reviews", () => {
    const whole = onlyFilms(
      [
        { title: "A Quiet Orbit", year: 2019, rating: 4.5, review: null },
        { title: "Halogen", year: 2022, rating: 3, review: "Bright and loud." },
        { title: "Salt Road", year: 2001, rating: null, review: LONG },
      ],
      [{ title: "Salt Road", year: 2001, watchedOn: "2026-03-02", rewatch: false, rating: null, review: LONG }],
    );
    const marks = (reviews?: ReviewChoice) => {
      const { after, summary } = keepWhole(NOTHING, choiceFor(whole, [], reviews), "first", NOW, ids());
      return { marks: after.logs.map((log) => [log.film.title, log.unpublished]), films: summary.films };
    };

    it('"private" marks every written log unpublished, and a log with no words is not marked', () => {
      const kept = marks("private");
      expect(kept.marks).toEqual([
        ["A Quiet Orbit", undefined],
        ["Halogen", true],
        ["Salt Road", true],
      ]);
      expect(kept.films).toMatchObject({ published: 0, keptPrivate: 2 });
    });

    it('"publish" marks none, so the long review and the short one are both published', () => {
      const kept = marks("publish");
      expect(kept.marks).toEqual([
        ["A Quiet Orbit", undefined],
        ["Halogen", undefined],
        ["Salt Road", undefined],
      ]);
      expect(kept.films).toMatchObject({ published: 2, keptPrivate: 0 });
    });

    it("keeps reviews private when no choice was made", () => {
      expect(marks()).toEqual(marks("private"));
    });
  });

  it("ignores the choice for our own download: every log comes back as it was", () => {
    const orbit = TMDB["A Quiet Orbit"];
    const entries = [
      { id: "mine-2", loggedAt: "2026-03-01T21:00:00.000Z", watchedOn: "2026-03-01", rating: 5, text: LONG, rewatch: true as const, tags: ["70mm"] },
      { id: "mine-1", loggedAt: "2024-01-01T21:00:00.000Z", watchedOn: "2024-01-01", text: LONG, unpublished: true as const, where: "The Rex", onlyMe: true as const },
    ];
    const whole = onlyFilms([{ title: "A Quiet Orbit", year: 2019, rating: 5, review: LONG, known: orbit, entries }] as Choice["whole"]["films"]);

    for (const reviews of ["private", "publish"] as const) {
      const { after, summary } = keepWhole(NOTHING, { whole, chosen: [orbit], skipped: new Set(), reviews }, "back", NOW, ids());
      const film = { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: orbit.poster };
      expect(after.logs).toEqual(entries.map((entry) => ({ ...entry, film, importId: "back" })));
      expect(summary.films).toMatchObject({ added: 1, logs: 2, published: 1, keptPrivate: 1 });
    }
  });

  it("sets an unmatched film aside with everything that should happen once it is found", () => {
    const { after } = first();
    expect(after.trail.aside).toEqual([
      {
        id: "the lost reel|1970",
        importId: "first",
        title: "The Lost Reel",
        year: 1970,
        logged: true,
        entries: [{ watchedOn: "2025-06-09", rating: 5, text: "Found it in a drawer.", unpublished: true }],
        wanted: false,
        lists: [{ listId: "id-3", position: 1, note: "Rare" }],
      },
      { id: "unknown harbour|1999", importId: "first", title: "Unknown Harbour", year: 1999, logged: false, wanted: true, lists: [] },
    ]);
  });

  it("writes a trail the browser can read back unchanged", () => {
    const { after } = first();
    expect(parseTrail(JSON.stringify(after.trail))).toEqual(after.trail);
  });

  it("leaves out for good a film the person skipped, and counts it", () => {
    const { after, summary } = keepWhole(NOTHING, choiceFor(EXPORT, ["The Lost Reel", "Unknown Harbour"]), "first", NOW, ids());
    expect(after.trail.aside).toEqual([]);
    expect(summary.aside.added).toBe(0);
    // Only The Lost Reel is one of the logged films.
    expect(summary.films.skipped).toBe(1);
  });

  it("adds nothing when the same file is brought twice, and counts every log as already kept", () => {
    const once = first();
    const twice = keepWhole(once.after, choiceFor(EXPORT), "second", LATER, ids("again"));
    expect(twice.after).toEqual(once.after);
    expect(twice.after.logs).toBe(once.after.logs);
    expect(twice.after.trail).toBe(once.after.trail);
    expect(twice.summary).toEqual({
      films: { ...NO_FILMS, alreadyKept: 2 },
      want: { added: 0, alreadySaved: 1, alreadyLogged: 1, noRoom: 0 },
      lists: { added: 0, alreadyHere: 1, noRoom: 0, filmsNoRoom: 0 },
      aside: { added: 0, noRoom: 0 },
    });
  });

  it("adds nothing when a file with dated entries is brought twice", () => {
    const whole = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: 4, review: null, undatedReview: null }],
      [
        { title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: false, rating: 2 },
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: true, rating: 4 },
      ],
    );
    const once = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());
    const twice = keepWhole(once.after, choiceFor(whole), "second", LATER, ids("again"));
    expect(twice.after.logs).toBe(once.after.logs);
    expect(twice.summary.films).toEqual({ ...NO_FILMS, alreadyKept: 2 });
  });

  it("adds only the new logs of a newer export, and leaves the ones already here exactly as they are", () => {
    const older = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: 2, review: null, undatedReview: null }],
      [{ title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: false, rating: 2 }],
    );
    const newer = onlyFilms(
      [
        { title: "Halogen", year: 2022, rating: 5, review: null, undatedReview: null },
        { title: "Salt Road", year: 2001, rating: 4, review: null, undatedReview: null },
      ],
      [
        // The older entry again, with a rating the person changed there since. Ours is not touched.
        { title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: false, rating: 3 },
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: true, rating: 5 },
        { title: "Salt Road", year: 2001, watchedOn: "2026-03-02", rewatch: false, rating: 4 },
      ],
    );
    const once = keepWhole(NOTHING, choiceFor(older), "first", NOW, ids());
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));

    expect(twice.summary.films).toEqual({ ...NO_FILMS, added: 2, logs: 2, alreadyKept: 1 });
    expect(twice.after.logs[0]).toBe(once.after.logs[0]);
    expect(twice.after.logs.map((log) => [log.id, log.film.title, log.watchedOn, log.rating, log.importId, log.loggedAt])).toEqual([
      ["id-1", "Halogen", "2025-03-01", 2, "first", NOW],
      ["newer-1", "Halogen", "2026-03-01", 5, "second", LATER],
      ["newer-2", "Salt Road", "2026-03-02", 4, "second", LATER],
    ]);
  });

  it("gives a log an earlier file left without a date the date from a newer one, and keeps what it already says", () => {
    const once = first();
    const newer: WholeExport = {
      ...EXPORT,
      films: [
        { title: "A Quiet Orbit", year: 2019, rating: 5, review: "Better the second time." },
        { title: "Halogen", year: 2022, rating: 3, review: "Bright and loud." },
        { title: "Salt Road", year: 2001, rating: 4, review: null },
      ],
      diary: [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-02-02", rewatch: false, rating: 5, review: "Better the second time." }],
    };
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));

    expect(twice.summary.films).toEqual({ ...NO_FILMS, added: 1, logs: 1, updated: 1, alreadyKept: 1 });
    // Its own rating stays. It had no words, so it takes the file's, kept private.
    expect(twice.after.logs.find((log) => log.film.tmdbId === 1)).toEqual({
      ...once.after.logs[0],
      watchedOn: "2026-02-02",
      text: "Better the second time.",
      unpublished: true,
    });
    expect(twice.after.logs.find((log) => log.film.tmdbId === 4)).toMatchObject({ rating: 4, importId: "second", loggedAt: LATER });
    expect(twice.after.trail.imports.at(-1)?.before).toEqual([once.after.logs[0]]);
  });

  it("never changes a log made in the log window, and counts the file's log of that day as already kept", () => {
    const own: MyLog = { ...ownLog, film: { filmId: "halogen", tmdbId: 2, title: "Halogen" }, watchedOn: "2026-03-01", rating: 1, text: "My own words." };
    const whole = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: 5, review: "From the file.", undatedReview: null }],
      [{ title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: false, rating: 5, review: "From the file." }],
    );
    const { after, summary } = keepWhole({ ...NOTHING, logs: [own] }, choiceFor(whole), "first", NOW, ids());
    expect(after.logs).toEqual([own]);
    expect(after.logs[0]).toBe(own);
    expect(summary.films).toEqual({ ...NO_FILMS, alreadyKept: 1 });
  });

  it("does not put a film in Want to watch twice, or one that was saved by hand", () => {
    const saved = addSaved([], { ...toSavedFilm(TMDB["Nine Pears"]), filmId: "nine-pears", inCatalogue: true }, NOW);
    const { after, summary } = keepWhole({ ...NOTHING, saved }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.saved).toBe(saved);
    expect(summary.want).toMatchObject({ added: 0, alreadySaved: 1 });
  });

  it("stops at the most films Want to watch holds, and counts the rest", () => {
    const full: SavedFilm[] = Array.from({ length: SAVED_FILMS_MAX }, (_, n) => ({ filmId: `own-${n}`, title: `Own ${n}`, inCatalogue: true, savedAt: NOW }));
    const { after, summary } = keepWhole({ ...NOTHING, saved: full }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.saved).toBe(full);
    expect(summary.want).toMatchObject({ added: 0, noRoom: 1 });
  });

  it("makes no list when the person has every list they may, and counts it", () => {
    let lists: FilmList[] = [];
    for (let n = 0; n < LISTS_MAX; n++) lists = createList(lists, { id: `own-${n}`, name: `Own ${n}` }, NOW);
    const { after, summary } = keepWhole({ ...NOTHING, lists }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.lists).toBe(lists);
    expect(summary.lists).toMatchObject({ added: 0, noRoom: 1 });
    // No list was made, so the unmatched film is not waiting for one.
    expect(after.trail.aside.find((film) => film.title === "The Lost Reel")?.lists).toEqual([]);
  });

  it("fills a list only as far as a list goes, and counts the films that did not fit", () => {
    const films = Array.from({ length: LIST_FILMS_MAX + 3 }, (_, n) => ({ title: `Film ${n}`, year: 2000, note: "" }));
    const whole: WholeExport = { films: [], diary: [], warnings: [], wanted: [], lists: [{ name: "Long", description: "", url: "", films }] };
    const chosen = films.map((film, n) => ({ tmdbId: n + 1, title: film.title }));
    const { after, summary } = keepWhole(NOTHING, { whole, chosen, skipped: new Set() }, "first", NOW, ids());
    expect(after.lists[0].entries).toHaveLength(LIST_FILMS_MAX);
    expect(summary.lists).toMatchObject({ added: 1, filmsNoRoom: 3 });
  });

  it("gives a list with no name a plain one", () => {
    const whole: WholeExport = { films: [], diary: [], warnings: [], wanted: [], lists: [{ name: "  ", description: "", url: "", films: [{ title: "Halogen", year: 2022, note: "" }] }] };
    const { after } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());
    expect(after.lists[0].name).toBe(UNNAMED_LIST);
  });

  it("brings a list again once the person has deleted the one brought before", () => {
    const once = first();
    const without = { ...once.after, lists: [] };
    const twice = keepWhole(without, choiceFor(EXPORT), "second", LATER, ids("again"));
    expect(twice.summary.lists).toMatchObject({ added: 1, alreadyHere: 0 });
  });
});

describe("undoWhole", () => {
  it("takes back everything the import added", () => {
    expect(undoWhole(first().after, "first")).toEqual(NOTHING);
  });

  it("touches nothing the person added themselves", () => {
    const own = addFilm(createList([], { id: "own", name: "My own list" }, NOW), "own", mine, NOW);
    const before: Everything = { ...NOTHING, logs: [ownLog], saved: addSaved([], mine, NOW), lists: own };
    const { after } = keepWhole(before, choiceFor(EXPORT), "first", LATER, ids());
    expect(undoWhole(after, "first")).toEqual(before);
  });

  it("removes only that import's logs, and leaves a log made in the log window", () => {
    const earlier = keepWhole({ ...NOTHING, logs: [ownLog] }, choiceFor(onlyFilms([{ title: "Nine Pears", year: 1987, rating: 2, review: null }])), "earlier", NOW, ids("old"));
    const { after } = keepWhole(earlier.after, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.logs).toHaveLength(4);

    const undone = undoWhole(after, "first");
    expect(undone.logs.map((log) => [log.id, log.importId])).toEqual([
      ["own-1", undefined],
      ["old-1", "earlier"],
    ]);
    expect(undone.logs[0]).toBe(ownLog);
  });

  it("leaves a film the person saved again themselves, and a film they put in a brought-over list", () => {
    const { after } = first();
    const pears = toSavedFilm(TMDB["Nine Pears"]);
    // They took the film off Want to watch and later saved it again, and added a film of their own to the list.
    const changed: Everything = { ...after, saved: addSaved([], pears, LATER), lists: addFilm(after.lists, "id-3", mine, LATER) };
    const undone = undoWhole(changed, "first");

    expect(undone.saved).toEqual(changed.saved);
    expect(undone.lists).toHaveLength(1);
    expect(undone.lists[0].entries.map((entry) => entry.film.filmId)).toEqual(["my-own-film"]);
    expect(undone.logs).toEqual([]);
  });

  it("undoing a newer export removes its new logs and puts a log it gave a date back as it was", () => {
    const once = first();
    const newer = onlyFilms(
      [
        { title: "A Quiet Orbit", year: 2019, rating: 1, review: null },
        { title: "Salt Road", year: 2001, rating: 4, review: null },
      ],
      [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-02-02", rewatch: false, rating: 1 }],
    );
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));
    expect(twice.after.logs.find((log) => log.film.tmdbId === 1)).toMatchObject({ watchedOn: "2026-02-02", rating: 4.5 });

    const undone = undoWhole(twice.after, "second");
    expect(undone).toEqual(once.after);
  });

  it("leaves a log the import added that was changed since, and no longer counts it", () => {
    const { after } = first();
    // The account marks a log that was changed after it was saved (toMyLog in lib/logs/saved.ts).
    const changed: Everything = { ...after, logs: after.logs.map((log) => (log.id === "id-2" ? { ...log, text: "I came round to it.", edited: true as const } : log)) };
    expect(latestWholeImport(changed)).toMatchObject({ films: 1, stays: { logs: 1, filled: 0, lists: 0 } });

    const undone = undoWhole(changed, "first");
    expect(undone.logs).toEqual([changed.logs[1]]);
    // Only that log is left of the import, so there is nothing more to undo.
    expect(latestWholeImport(undone)).toBeNull();
  });

  it("leaves a log the import gave a date as it is, when it was changed since", () => {
    const once = first();
    const newer = onlyFilms(
      [{ title: "A Quiet Orbit", year: 2019, rating: 1, review: null }],
      [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-02-02", rewatch: false, rating: 1 }],
    );
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));
    expect(twice.after.trail.imports[1].filled).toMatchObject([{ id: "id-1", watchedOn: "2026-02-02" }]);
    // They wrote about it afterwards.
    const changed: Everything = { ...twice.after, logs: twice.after.logs.map((log) => (log.id === "id-1" ? { ...log, text: "Better the second time." } : log)) };
    expect(latestWholeImport({ ...changed, logs: [...changed.logs, { ...ownLog, id: "id-9", importId: "second" }] })).toMatchObject({ importId: "second", stays: { filled: 1 } });

    expect(undoWhole(changed, "second").logs).toBe(changed.logs);
    // Unchanged, it goes back as it was.
    expect(undoWhole(twice.after, "second").logs).toEqual(once.after.logs);
  });

  it("puts a filled-in log back from a record made before how the import left it was noted", () => {
    const once = first();
    const newer = onlyFilms(
      [{ title: "A Quiet Orbit", year: 2019, rating: 1, review: null }],
      [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-02-02", rewatch: false, rating: 1 }],
    );
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));
    const old: Everything = { ...twice.after, trail: { ...twice.after.trail, imports: twice.after.trail.imports.map(({ filled, ...record }) => (void filled, record)) } };
    expect(undoWhole(old, "second").logs).toEqual(once.after.logs);
  });

  it("leaves a film the person had saved before the import, which the import also listed", () => {
    const pears = toSavedFilm(TMDB["Nine Pears"]);
    const before: Everything = { ...NOTHING, saved: addSaved([], pears, "2026-11-01T09:00:00.000Z") };
    const { after, summary } = keepWhole(before, choiceFor(EXPORT), "first", NOW, ids());
    expect(summary.want).toMatchObject({ added: 0, alreadySaved: 1 });
    expect(undoWhole(after, "first").saved).toBe(before.saved);
    // The same from a browser that did not run the import.
    expect(undoWhole({ ...after, trail: NOTHING.trail }, "first").saved).toBe(before.saved);
  });

  it("gives back the very same Everything when the import has nothing here", () => {
    const { after } = first();
    const undone = undoWhole(after, "nobody");
    expect(undone.logs).toBe(after.logs);
    expect(undone.trail).toBe(after.trail);
  });
});

describe("undoWhole in a browser that did not run the import", () => {
  /** The account as another browser reads it: everything the import saved, and no note of it. */
  const elsewhere = (all: Everything): Everything => ({ ...all, trail: { aside: [], imports: [] } });

  it("removes the logs, the films for Want to watch and the lists that carry the import's moment", () => {
    const other = elsewhere(first().after);
    expect(recordFromAccount(other, "first")).toEqual({
      importId: "first",
      at: NOW,
      savedFilmIds: ["tmdb-3"],
      lists: [{ listId: "id-3", source: "", filmIds: ["tmdb-4", "tmdb-1"] }],
      before: [],
      elsewhere: true,
    });
    expect(latestWholeImport(other)).toEqual({ importId: "first", films: 2, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: true, putBack: 0 });
    expect(undoWhole(other, "first")).toEqual(NOTHING);
  });

  it("touches nothing the person made themselves, before the import or after it", () => {
    const own = addFilm(createList([], { id: "own", name: "My own list" }, "2026-11-01T09:00:00.000Z"), "own", mine, "2026-11-01T09:00:00.000Z");
    const before: Everything = { ...NOTHING, logs: [ownLog], saved: addSaved([], mine, "2026-11-01T09:00:00.000Z"), lists: own };
    const { after } = keepWhole(before, choiceFor(EXPORT), "first", NOW, ids());
    // Afterwards they saved a film, made a list and logged a film, all by hand.
    const salt = toSavedFilm(TMDB["Salt Road"]);
    const later: Everything = {
      ...after,
      logs: [...after.logs, { ...ownLog, id: "own-2", loggedAt: LATER }],
      saved: addSaved(after.saved, salt, LATER),
      lists: addFilm(createList(after.lists, { id: "later", name: "Made later" }, LATER), "later", salt, LATER),
    };
    const undone = undoWhole(elsewhere(later), "first");
    expect(undone.logs.map((log) => log.id)).toEqual(["own-1", "own-2"]);
    expect(undone.saved.map((film) => film.filmId)).toEqual(["my-own-film", "tmdb-4"]);
    expect(undone.lists.map((list) => list.id).sort()).toEqual(["later", "own"]);
  });

  it("leaves a film they took off and saved again, and keeps a brought-over list they added a film to, with only that film", () => {
    const { after } = first();
    const pears = toSavedFilm(TMDB["Nine Pears"]);
    const changed = elsewhere({ ...after, saved: addSaved([], pears, LATER), lists: addFilm(after.lists, "id-3", mine, LATER) });
    expect(latestWholeImport(changed)).toMatchObject({ films: 2, want: 0, lists: 0, stays: { lists: 1 }, elsewhere: true, putBack: 0 });

    const undone = undoWhole(changed, "first");
    expect(undone.saved).toBe(changed.saved);
    expect(undone.lists[0].entries.map((entry) => entry.film.filmId)).toEqual(["my-own-film"]);
    expect(undone.logs).toEqual([]);
  });

  it("leaves a log that was changed since", () => {
    const { after } = first();
    const changed = elsewhere({ ...after, logs: after.logs.map((log) => (log.id === "id-1" ? { ...log, rating: 2, edited: true as const } : log)) });
    expect(undoWhole(changed, "first").logs).toEqual([changed.logs[0]]);
  });

  it("cannot tell what our own download put back, so it leaves that, and the record says it may not be all", () => {
    // Logs from our own download keep the moments they were first made, and so do its films and lists.
    const logs: MyLog[] = [
      { ...ownLog, id: "a", importId: "restore", loggedAt: "2026-01-01T10:00:00.000Z" },
      { ...ownLog, id: "b", importId: "restore", loggedAt: "2026-02-01T10:00:00.000Z" },
    ];
    const saved = addSaved([], mine, "2026-01-01T10:00:00.000Z");
    const other: Everything = { ...NOTHING, logs, saved };
    expect(recordFromAccount(other, "restore")).toMatchObject({ savedFilmIds: [], lists: [], elsewhere: true });
    const undone = undoWhole(other, "restore");
    expect(undone.logs).toEqual([]);
    expect(undone.saved).toBe(saved);
  });

  it("notes the import in the trail, so an undo that goes in steps still knows it once its logs are gone", () => {
    const other = elsewhere(first().after);
    const noted = withRecord(other, "first");
    expect(noted.trail.imports).toMatchObject([{ importId: "first", elsewhere: true, savedFilmIds: ["tmdb-3"] }]);
    expect(parseTrail(JSON.stringify(noted.trail))).toEqual(noted.trail);
    // The logs go first, as they do in an account.
    const logsGone: Everything = { ...noted, logs: undoWhole(noted, "first").logs };
    expect(latestWholeImport(logsGone)).toMatchObject({ importId: "first", films: 0, want: 1, lists: 1, elsewhere: true, putBack: 0 });
    expect(undoWhole(logsGone, "first")).toEqual(NOTHING);
    // Without the note, nothing would say which films were the import's.
    expect(undoWhole({ ...other, logs: [] }, "first").saved).toBe(other.saved);
  });

  it("changes nothing for a browser that has the note, or an import with no logs here", () => {
    const { after } = first();
    expect(withRecord(after, "first")).toBe(after);
    expect(withRecord(after, "nobody")).toBe(after);
    expect(recordFromAccount(after, "nobody")).toBeNull();
  });
});

describe("undoWhole with the account's own record of the import (#358)", () => {
  /** The account as another browser reads it, and the record the account kept when the import ran. */
  const elsewhere = (all: Everything) => ({ other: { ...all, trail: { aside: [], imports: [] } } as Everything, known: all.trail.imports });

  /** A newer file that gives the undated log of A Quiet Orbit its watch date, and adds nothing. */
  const filledIn = () => {
    const newer = onlyFilms(
      [{ title: "A Quiet Orbit", year: 2019, rating: 1, review: null }],
      [{ title: "A Quiet Orbit", year: 2019, watchedOn: "2026-02-02", rewatch: false, rating: 1 }],
    );
    const once = first();
    return { once, twice: keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer")) };
  };

  it("reads the account's record before this browser's note, and that before what the account shows", () => {
    const { after } = first();
    const [note] = after.trail.imports;
    // The three disagree about Want to watch: the account's record says the import saved nothing there.
    const known = [{ ...note, savedFilmIds: [] }];
    expect(latestWholeImport(after, known)).toMatchObject({ importId: "first", want: 0, elsewhere: false });
    expect(undoWhole(after, "first", known).saved).toBe(after.saved);
    // With no record in the account, the note. With neither, the account itself.
    expect(latestWholeImport(after)).toMatchObject({ want: 1, elsewhere: false });
    expect(latestWholeImport({ ...after, trail: NOTHING.trail })).toMatchObject({ want: 1, elsewhere: true });
    // A record of some other import says nothing of this one.
    expect(latestWholeImport({ ...after, trail: NOTHING.trail }, [{ importId: "other", at: LATER, savedFilmIds: [], lists: [], before: [] }])).toMatchObject({ importId: "first", want: 1, elsewhere: true });
  });

  it("puts back a watch date the import gave a log that was already there, from a browser that did not run it", () => {
    const { once, twice } = filledIn();
    const { other, known } = elsewhere(twice.after);
    // Without the record the logs say nothing of the second import, so nothing is offered and nothing is put back.
    expect(latestWholeImport(other)).toMatchObject({ importId: "first" });
    expect(undoWhole(other, "second").logs).toBe(other.logs);

    expect(latestWholeImport(other, known)).toEqual({ importId: "second", films: 0, want: 0, lists: 0, putBack: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false });
    expect(undoWhole(other, "second", known).logs).toEqual(once.after.logs);
  });

  it("leaves a filled-in log that was changed since, there too", () => {
    const { twice } = filledIn();
    const { other, known } = elsewhere({ ...twice.after, logs: twice.after.logs.map((log) => (log.id === "id-1" ? { ...log, rating: 5 } : log)) });
    expect(latestWholeImport(other, known)).toMatchObject({ importId: "first" });
    const undone = undoWhole(other, "second", known);
    expect(undone.logs).toBe(other.logs);
  });

  it("holds to every rule about what the person made, as the browser that ran the import does", () => {
    const { after } = first();
    const pears = toSavedFilm(TMDB["Nine Pears"]);
    // She took the import's film off and saved it again, added a film of her own to its list, and changed one of its logs.
    const { other, known } = elsewhere({
      ...after,
      logs: after.logs.map((log) => (log.id === "id-1" ? { ...log, rating: 2, edited: true as const } : log)),
      saved: addSaved([], pears, LATER),
      lists: addFilm(after.lists, "id-3", mine, LATER),
    });
    expect(latestWholeImport(other, known)).toEqual({ importId: "first", films: 1, want: 0, lists: 0, putBack: 0, stays: { logs: 1, filled: 0, lists: 1 }, elsewhere: false });
    const undone = undoWhole(other, "first", known);
    expect(undone.logs.map((log) => log.id)).toEqual(["id-1"]);
    expect(undone.saved).toBe(other.saved);
    expect(undone.lists[0].entries.map((entry) => entry.film.filmId)).toEqual(["my-own-film"]);
  });

  it("takes nothing that a record names and the account does not have: an import that stopped halfway", () => {
    const { after } = first();
    // The record was kept before the first write, and only the logs got to the account.
    const { other, known } = elsewhere({ ...after, saved: [], lists: [] });
    const own = addSaved([], toSavedFilm(TMDB["Nine Pears"]), LATER);
    expect(undoWhole({ ...other, saved: own }, "first", known)).toEqual({ ...NOTHING, saved: own });
  });

  it("offers the newest import that has something here, whichever of the account and this browser knows it", () => {
    const { once, twice } = filledIn();
    const [firstNote, secondNote] = twice.after.trail.imports;
    // This browser ran the first import, and the account has the record of the second.
    const here: Everything = { ...twice.after, trail: { aside: [], imports: [firstNote] } };
    expect(latestWholeImport(here, [secondNote])).toMatchObject({ importId: "second", putBack: 1 });
    expect(latestWholeImport({ ...here, logs: once.after.logs }, [secondNote])).toMatchObject({ importId: "first", films: 2 });
  });
});

describe("findAside", () => {
  it("puts a found film everywhere it was waiting to go: its entries become logs under the original import, and it takes its place in the list", () => {
    const { after } = first();
    const found = findAside(after, "the lost reel|1970", LOST, LATER, ids("found"));

    expect(found.logs).toHaveLength(3);
    expect(found.logs.at(-1)).toEqual({
      id: "found-1",
      film: { filmId: "tmdb-9", tmdbId: 9, title: "The Lost Reel", year: 1971 },
      watchedOn: "2025-06-09",
      rating: 5,
      text: "Found it in a drawer.",
      unpublished: true,
      // The import's own moment and id, not the moment it was found.
      loggedAt: NOW,
      importId: "first",
    });
    expect(findList(found.lists, "id-3")?.entries.map((entry) => [entry.film.title, entry.note])).toEqual([
      ["Salt Road", "The storm"],
      ["The Lost Reel", "Rare"],
      ["A Quiet Orbit", ""],
    ]);
    // It was logged, so it does not go into Want to watch.
    expect(found.saved).toBe(after.saved);
    expect(found.trail.aside.map((film) => film.title)).toEqual(["Unknown Harbour"]);
  });

  it("turns every entry of a set-aside film into a log", () => {
    const whole = onlyFilms(
      [{ title: "The Lost Reel", year: 1970, rating: 5, review: LONG, undatedReview: null }],
      [
        { title: "The Lost Reel", year: 1970, watchedOn: "2024-06-09", rewatch: false, rating: 3 },
        { title: "The Lost Reel", year: 1970, watchedOn: "2025-06-09", rewatch: true, rating: 5, review: LONG, tags: ["archive"] },
      ],
    );
    const { after } = keepWhole(NOTHING, choiceFor(whole, [], "publish"), "first", NOW, ids());
    expect(after.logs).toEqual([]);

    const found = findAside(after, "the lost reel|1970", LOST, LATER, ids("found"));
    const film = { filmId: "tmdb-9", tmdbId: 9, title: "The Lost Reel", year: 1971 };
    expect(found.logs).toEqual([
      { id: "found-1", film, watchedOn: "2025-06-09", rating: 5, text: LONG, rewatch: true, tags: ["archive"], loggedAt: NOW, importId: "first" },
      { id: "found-2", film, watchedOn: "2024-06-09", rating: 3, text: "", loggedAt: NOW, importId: "first" },
    ]);
    expect(undoWhole(found, "first").logs).toEqual([]);
  });

  it("reads a film set aside before every entry was kept as one log, with its review kept private", () => {
    const { after } = first();
    const old: Everything = {
      ...after,
      trail: {
        ...after.trail,
        aside: [{ id: "old|", importId: "first", title: "Old", year: null, logged: true, rating: 3.5, review: { text: "Kept from before." }, watchedOn: "2023-01-02", wanted: false, lists: [] }],
      },
    };
    const found = findAside(old, "old|", LOST, LATER, ids("found"));
    expect(found.logs.at(-1)).toMatchObject({ id: "found-1", rating: 3.5, watchedOn: "2023-01-02", text: "Kept from before.", unpublished: true, importId: "first" });
  });

  it("puts a found film that was saved for later into Want to watch", () => {
    const { after } = first();
    const harbour: MatchedFilm = { tmdbId: 8, title: "Unknown Harbor", year: 1999 };
    const found = findAside(after, "unknown harbour|1999", harbour, LATER, ids("found"));
    expect(found.saved.map((film) => film.title)).toEqual(["Nine Pears", "Unknown Harbor"]);
    expect(found.logs).toBe(after.logs);
  });

  it("still belongs to its import, so undoing the import takes the found films back too", () => {
    const { after } = first();
    const newId = ids("found");
    const found = findAside(findAside(after, "the lost reel|1970", LOST, LATER, newId), "unknown harbour|1999", { tmdbId: 8, title: "Unknown Harbor" }, LATER, newId);
    expect(undoWhole(found, "first")).toEqual(NOTHING);
  });

  it("does nothing for a film that is not set aside", () => {
    const { after } = first();
    expect(findAside(after, "nobody|", LOST, LATER, ids("found"))).toBe(after);
  });
});

describe("dismissAside", () => {
  it("stops waiting for one film and changes nothing else", () => {
    const { after } = first();
    const dismissed = dismissAside(after, "unknown harbour|1999");
    expect(dismissed.trail.aside.map((film) => film.title)).toEqual(["The Lost Reel"]);
    expect(dismissed.logs).toBe(after.logs);
    expect(dismissed.trail.imports).toBe(after.trail.imports);
    expect(dismissAside(after, "nobody|")).toBe(after);
  });
});

describe("latestWholeImport", () => {
  it("is null when nothing was brought, or when every log was made in the log window", () => {
    expect(latestWholeImport(NOTHING)).toBeNull();
    expect(latestWholeImport({ ...NOTHING, logs: [ownLog] })).toBeNull();
  });

  it("counts what the newest import still has here", () => {
    const once = first();
    expect(latestWholeImport(once.after)).toEqual({ importId: "first", films: 2, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });

    const newer = onlyFilms([{ title: "Salt Road", year: 2001, rating: null, review: null }]);
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids("newer"));
    expect(latestWholeImport(twice.after)).toEqual({ importId: "second", films: 1, want: 0, lists: 0, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });
    expect(latestWholeImport(undoWhole(twice.after, "second"))).toEqual({ importId: "first", films: 2, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });
  });

  it("counts films, not logs", () => {
    const whole = onlyFilms(
      [{ title: "Halogen", year: 2022, rating: null, review: null, undatedReview: null }],
      [
        { title: "Halogen", year: 2022, watchedOn: "2025-03-01", rewatch: false, rating: null },
        { title: "Halogen", year: 2022, watchedOn: "2026-03-01", rewatch: true, rating: null },
      ],
    );
    const { after } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());
    expect(latestWholeImport(after)).toEqual({ importId: "first", films: 1, want: 0, lists: 0, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });
  });

  it("still finds an import that left no trail in this browser, and counts what the account shows of it", () => {
    const { after } = first();
    expect(latestWholeImport({ ...after, trail: { aside: [], imports: [] } })).toEqual({ importId: "first", films: 2, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: true, putBack: 0 });
  });
});

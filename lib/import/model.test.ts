import { describe, expect, it } from "vitest";
import { LOG_STORED_TEXT_MAX_CHARS, LOG_TAGS_MAX, REVIEW_MIN_CHARS } from "@/lib/config";
import type { ImportedDiaryEntry, ImportedFilm } from "@/lib/letterboxd/parse";
import type { MatchedFilm } from "./match";
import { diaryByFilm, entriesOf, logsToKeep, toLogFilm, toLogs, withChoice, type FileEntry } from "./model";
import type { SourceFilm } from "./sources/types";

// Every film and review here is made up.
const orbit: MatchedFilm = { tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" };
const halogen: MatchedFilm = { tmdbId: 2, title: "Halogen", year: 2022 };
const pears: MatchedFilm = { tmdbId: 3, title: "Nine Pears" };

const film = (title: string, year: number | null, rating: number | null = null, review: string | null = null): ImportedFilm => ({
  title,
  year,
  rating,
  review,
});
const watched = (title: string, year: number | null, watchedOn: string, more: Partial<ImportedDiaryEntry> = {}): ImportedDiaryEntry => ({
  title,
  year,
  watchedOn,
  rewatch: false,
  rating: null,
  ...more,
});

/** Long enough to be published. */
const LONG = "Nothing happens twice, and then everything does. ".repeat(REVIEW_MIN_CHARS).slice(0, REVIEW_MIN_CHARS + 10);

describe("diaryByFilm", () => {
  it("gathers each film's viewings by title and year, whatever the capitals, in the diary's own order", () => {
    const diary = [
      watched("A Quiet Orbit", 2019, "2023-01-01"),
      watched("Halogen", 2022, "2024-01-01"),
      watched("a quiet orbit", 2019, "2025-06-09"),
      watched("A Quiet Orbit", null, "2025-07-07"),
    ];
    const byFilm = diaryByFilm(diary);
    expect([...byFilm.keys()]).toEqual(["a quiet orbit|2019", "halogen|2022", "a quiet orbit|"]);
    expect(byFilm.get("a quiet orbit|2019")?.map((entry) => entry.watchedOn)).toEqual(["2023-01-01", "2025-06-09"]);
  });

  it("is empty for an empty diary", () => {
    expect(diaryByFilm([]).size).toBe(0);
  });
});

describe("entriesOf", () => {
  it("makes one log without a date of a film that is only in a ratings file or a watched file", () => {
    expect(entriesOf(film("Halogen", 2022, 3.5))).toEqual({ entries: [{ rating: 3.5, text: "" }], ratingLeftOut: false });
    // Watched and never rated: still one log, so the film is not dropped.
    expect(entriesOf(film("Halogen", 2022))).toEqual({ entries: [{ text: "" }], ratingLeftOut: false });
    expect(entriesOf(film("Halogen", 2022), [])).toEqual({ entries: [{ text: "" }], ratingLeftOut: false });
  });

  it("puts the writing of a film with no dated viewing on its one log", () => {
    expect(entriesOf(film("Halogen", 2022, 2, "All switch and no light.")).entries).toEqual([{ rating: 2, text: "All switch and no light." }]);
    expect(entriesOf({ ...film("Halogen", 2022, 2, "Newest."), undatedReview: "No day." }).entries).toEqual([{ rating: 2, text: "No day." }]);
  });

  it("makes every dated viewing its own log, newest first, each with what that viewing had", () => {
    const viewings = [
      watched("Halogen", 2022, "2024-03-01", { rating: 2, review: "Too loud.", tags: ["cinema"] }),
      watched("Halogen", 2022, "2026-03-01", { rating: 4, rewatch: true, review: "Louder still.", tags: [" at home ", "At Home", "with Sam"] }),
      watched("Halogen", 2022, "2025-03-01", { rewatch: true }),
    ];
    expect(entriesOf({ ...film("Halogen", 2022, 4, "Louder still."), undatedReview: null }, viewings)).toEqual({
      entries: [
        { watchedOn: "2026-03-01", rating: 4, text: "Louder still.", rewatch: true, tags: ["at home", "with Sam"] },
        { watchedOn: "2025-03-01", text: "", rewatch: true },
        { watchedOn: "2024-03-01", rating: 2, text: "Too loud.", tags: ["cinema"] },
      ],
      ratingLeftOut: false,
    });
  });

  it("gives the film's own rating to the newest viewing when that viewing has none", () => {
    const viewings = [watched("Halogen", 2022, "2024-03-01", { rating: 2 }), watched("Halogen", 2022, "2026-03-01")];
    const { entries, ratingLeftOut } = entriesOf(film("Halogen", 2022, 4.5), viewings);
    expect(entries.map((entry) => [entry.watchedOn, entry.rating])).toEqual([
      ["2026-03-01", 4.5],
      ["2024-03-01", 2],
    ]);
    expect(ratingLeftOut).toBe(false);
  });

  it("never replaces a viewing's own rating, and says the film's rating was left out when the two differ", () => {
    const viewings = [watched("Halogen", 2022, "2024-03-01", { rating: 2 }), watched("Halogen", 2022, "2026-03-01", { rating: 3 })];
    const { entries, ratingLeftOut } = entriesOf(film("Halogen", 2022, 5), viewings);
    expect(entries.map((entry) => entry.rating)).toEqual([3, 2]);
    expect(ratingLeftOut).toBe(true);

    // The same rating in both places leaves nothing out.
    expect(entriesOf(film("Halogen", 2022, 3), viewings).ratingLeftOut).toBe(false);
    // A film with no rating of its own has nothing to leave out.
    expect(entriesOf(film("Halogen", 2022), viewings).ratingLeftOut).toBe(false);
  });

  it("puts writing with no watch date on the newest viewing that has no writing", () => {
    const viewings = [watched("Halogen", 2022, "2024-03-01"), watched("Halogen", 2022, "2026-03-01", { review: "On the day." }), watched("Halogen", 2022, "2025-03-01")];
    const { entries } = entriesOf({ ...film("Halogen", 2022, null, "On the day."), undatedReview: "No day." }, viewings);
    expect(entries.map((entry) => [entry.watchedOn, entry.text])).toEqual([
      ["2026-03-01", "On the day."],
      ["2025-03-01", "No day."],
      ["2024-03-01", ""],
    ]);
  });

  it("makes one more log, without a date, of undated writing when every viewing has its own", () => {
    const viewings = [watched("Halogen", 2022, "2026-03-01", { review: "On the day." })];
    const { entries } = entriesOf({ ...film("Halogen", 2022, null, "On the day."), undatedReview: "No day." }, viewings);
    expect(entries).toEqual([{ watchedOn: "2026-03-01", text: "On the day." }, { text: "No day." }]);
  });

  it("takes a reader's one review as undated only when no viewing carries the same words", () => {
    // This reader does not say which writing has a date: there is no `undatedReview` at all.
    const dated = [watched("Halogen", 2022, "2026-03-01", { review: "On the day." })];
    expect(entriesOf(film("Halogen", 2022, null, "On the day."), dated).entries).toEqual([{ watchedOn: "2026-03-01", text: "On the day." }]);

    const bare = [watched("Halogen", 2022, "2026-03-01")];
    expect(entriesOf(film("Halogen", 2022, null, "Somewhere, some time."), bare).entries).toEqual([{ watchedOn: "2026-03-01", text: "Somewhere, some time." }]);
  });

  it("keeps markup in a review as the exact characters, and every line break", () => {
    const text = `<b>Bold</b> &amp; <script>alert("x")</script>\n\n\tSecond paragraph.  `;
    expect(entriesOf(film("Halogen", 2022), [watched("Halogen", 2022, "2026-03-01", { review: text })]).entries[0].text).toBe(text);
    expect(entriesOf(film("Halogen", 2022, null, text)).entries[0].text).toBe(text);
  });

  it("cuts writing at the most a log stores, and tags at the most a log has", () => {
    const tooLong = "a".repeat(LOG_STORED_TEXT_MAX_CHARS + 5);
    const tags = Array.from({ length: LOG_TAGS_MAX + 4 }, (_, n) => `tag ${n}`);
    const { entries } = entriesOf(film("Halogen", 2022), [watched("Halogen", 2022, "2026-03-01", { review: tooLong, tags })]);
    expect(entries[0].text).toHaveLength(LOG_STORED_TEXT_MAX_CHARS);
    expect(entries[0].tags).toHaveLength(LOG_TAGS_MAX);
  });

  it("hands back the logs of a film from our own download as they are, whatever else the film says", () => {
    const entries: FileEntry[] = [{ id: "log-1", loggedAt: "2026-03-01T21:00:00.000Z", watchedOn: "2026-03-01", rating: 2, text: "Mine.", unpublished: true }];
    const ours: SourceFilm = { ...film("Halogen", 2022, 5, "Something else."), entries };
    const got = entriesOf(ours, [watched("Halogen", 2022, "2020-01-01", { rating: 1 })]);
    expect(got.entries).toBe(entries);
    expect(got.ratingLeftOut).toBe(false);
  });
});

describe("toLogFilm", () => {
  it("is the TMDB film as a log carries it, under the id a film without a page gets", () => {
    expect(toLogFilm(orbit)).toEqual({ filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" });
    expect(toLogFilm(pears)).toEqual({ filmId: "tmdb-3", tmdbId: 3, title: "Nine Pears" });
  });
});

describe("withChoice", () => {
  const entries: FileEntry[] = [
    { watchedOn: "2026-03-01", text: LONG },
    { watchedOn: "2025-03-01", text: "Short.", unpublished: true },
    { watchedOn: "2024-03-01", rating: 3, text: "" },
    { text: "   ", unpublished: true },
  ];

  it('"private" marks every written log unpublished, long or short, and no log without words', () => {
    expect(withChoice(entries, "private").map((entry) => entry.unpublished)).toEqual([true, true, undefined, undefined]);
  });

  it('"publish" marks none, even one that came marked', () => {
    const published = withChoice(entries, "publish");
    expect(published.map((entry) => entry.unpublished)).toEqual([undefined, undefined, undefined, undefined]);
    expect(published.every((entry) => !("unpublished" in entry))).toBe(true);
  });

  it("changes nothing else about an entry", () => {
    expect(withChoice([{ watchedOn: "2026-03-01", rating: 4, text: LONG, rewatch: true, tags: ["cinema"] }], "private")).toEqual([
      { watchedOn: "2026-03-01", rating: 4, text: LONG, rewatch: true, tags: ["cinema"], unpublished: true },
    ]);
  });

  it("leaves the logs of our own download as they were, whatever the choice", () => {
    expect(withChoice(entries, "publish", true)).toBe(entries);
    expect(withChoice(entries, "private", true)).toBe(entries);
  });
});

describe("toLogs", () => {
  it("makes each entry a log of the film it turned out to be", () => {
    const entries: FileEntry[] = [{ watchedOn: "2026-03-01", rating: 4, text: "" }, { text: "No day." }];
    expect(toLogs(entries, halogen)).toEqual([
      { watchedOn: "2026-03-01", rating: 4, text: "", film: { filmId: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022 } },
      { text: "No day.", film: { filmId: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022 } },
    ]);
    expect(toLogs([], halogen)).toEqual([]);
  });
});

describe("logsToKeep", () => {
  it("makes a log of every viewing of every found film, and one undated log of a film with no viewing", () => {
    const whole = {
      films: [film("A Quiet Orbit", 2019, 4.5, "Slow and sure."), film("Halogen", 2022), film("Nine Pears", null, 3)],
      diary: [watched("a quiet orbit", 2019, "2024-02-01"), watched("A Quiet Orbit", 2019, "2025-06-09", { rewatch: true }), watched("Nine Pears", null, "2023-01-01")],
    };
    const kept = logsToKeep(whole, [orbit, halogen, pears]);
    expect(kept.logs).toEqual([
      { film: toLogFilm(orbit), watchedOn: "2025-06-09", rating: 4.5, text: "Slow and sure.", rewatch: true, unpublished: true },
      { film: toLogFilm(orbit), watchedOn: "2024-02-01", text: "" },
      { film: toLogFilm(halogen), text: "" },
      { film: toLogFilm(pears), watchedOn: "2023-01-01", rating: 3, text: "" },
    ]);
    expect(kept.films).toBe(3);
    expect(kept.ratingsLeftOut).toBe(0);
  });

  it("leaves out a film with no match, and a film past the end of the matches", () => {
    const whole = { films: [film("A Quiet Orbit", 2019), film("Mystery", 1950), film("Halogen", 2022)], diary: [watched("Mystery", 1950, "2024-01-01")] };
    const kept = logsToKeep(whole, [orbit, null]);
    expect(kept.logs).toEqual([{ film: toLogFilm(orbit), text: "" }]);
    expect(kept.films).toBe(1);
  });

  it("counts each film whose own rating was left out", () => {
    const whole = {
      films: [film("A Quiet Orbit", 2019, 5), film("Halogen", 2022, 4), film("Nine Pears", null, 1)],
      diary: [
        watched("A Quiet Orbit", 2019, "2025-06-09", { rating: 2 }),
        watched("Halogen", 2022, "2025-06-10", { rating: 4 }),
        watched("Nine Pears", null, "2025-06-11", { rating: 3.5 }),
      ],
    };
    const kept = logsToKeep(whole, [orbit, halogen, pears]);
    expect(kept.ratingsLeftOut).toBe(2);
    expect(kept.logs.map((log) => log.rating)).toEqual([2, 4, 3.5]);
    // A film that was not found is not counted.
    expect(logsToKeep(whole, [null, halogen, null]).ratingsLeftOut).toBe(0);
  });

  it("keeps reviews private unless the person chose to publish them", () => {
    const whole = { films: [film("A Quiet Orbit", 2019, null, LONG), film("Halogen", 2022)], diary: [] };
    expect(logsToKeep(whole, [orbit, halogen]).logs.map((log) => log.unpublished)).toEqual([true, undefined]);
    expect(logsToKeep(whole, [orbit, halogen], "private").logs.map((log) => log.unpublished)).toEqual([true, undefined]);
    expect(logsToKeep(whole, [orbit, halogen], "publish").logs.map((log) => log.unpublished)).toEqual([undefined, undefined]);
  });

  it("makes one log of two that turn out to be the same film on the same day, the first keeping what it has", () => {
    const whole = {
      films: [film("Quiet Orbit", 2019, 3), film("A Quiet Orbit", 2020, 5, "The later row has the review.")],
      diary: [watched("Quiet Orbit", 2019, "2025-06-09"), watched("A Quiet Orbit", 2020, "2025-06-09"), watched("A Quiet Orbit", 2020, "2024-01-01")],
    };
    const kept = logsToKeep(whole, [orbit, orbit]);
    expect(kept.logs).toEqual([
      { film: toLogFilm(orbit), watchedOn: "2025-06-09", rating: 3, text: "The later row has the review.", unpublished: true },
      { film: toLogFilm(orbit), watchedOn: "2024-01-01", text: "" },
    ]);
    expect(kept.films).toBe(1);
  });

  it("makes one undated log of two undated logs of the same film", () => {
    const whole = { films: [film("Quiet Orbit", 2019), film("A Quiet Orbit", 2020, 5)], diary: [] };
    expect(logsToKeep(whole, [orbit, orbit]).logs).toEqual([{ film: toLogFilm(orbit), rating: 5, text: "" }]);
  });

  it("uses the logs of our own download as they were, and never folds two of them into one", () => {
    const entries: FileEntry[] = [
      { id: "b", loggedAt: "2026-03-01T22:00:00.000Z", watchedOn: "2026-03-01", rating: 5, text: LONG },
      { id: "a", loggedAt: "2026-03-01T15:00:00.000Z", watchedOn: "2026-03-01", rating: 2, text: LONG, unpublished: true },
    ];
    const ours: SourceFilm = { ...film("A Quiet Orbit", 2019, 5, LONG), known: orbit, entries };
    for (const choice of ["private", "publish"] as const) {
      const kept = logsToKeep({ films: [ours], diary: [] }, [orbit], choice);
      expect(kept.logs).toEqual(entries.map((entry) => ({ ...entry, film: toLogFilm(orbit) })));
      expect(kept).toMatchObject({ films: 1, ratingsLeftOut: 0 });
    }
  });

  it("gives nothing for a file with no films", () => {
    expect(logsToKeep({ films: [], diary: [] }, [])).toEqual({ logs: [], films: 0, ratingsLeftOut: 0 });
  });
});

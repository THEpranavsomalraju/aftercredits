import { describe, expect, it } from "vitest";
import { SAVED_FILMS_MAX } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import {
  addSaved,
  countFitting,
  filmToSave,
  fitsTonight,
  formatReleaseDate,
  hasSaved,
  idWithoutPage,
  isReleased,
  localDay,
  orderSaved,
  parseSaved,
  pickForTonight,
  removeSaved,
  splitByRelease,
  type SavedFilm,
} from "./model";

// Made-up saved films. Each test changes only the parts it is about.
function saved(filmId: string, parts: Partial<SavedFilm> = {}): SavedFilm {
  return { filmId, savedAt: "2026-01-01T10:00:00.000Z", title: `Film ${filmId}`, inCatalogue: true, year: 2001, ...parts };
}

const idsOf = (films: SavedFilm[]) => films.map((film) => film.filmId);

describe("filmToSave", () => {
  it("keeps what is needed to draw a film from our catalogue", () => {
    expect(filmToSave({ ...demoFilms[0], tmdbId: 7, poster: "https://image.tmdb.org/t/p/w500/a.jpg" })).toEqual({
      filmId: "orbit",
      title: "A Quiet Orbit",
      inCatalogue: true,
      year: 2019,
      runtime: 164,
      poster: "https://image.tmdb.org/t/p/w500/a.jpg",
      accent: "#f5a06a",
      tmdbId: 7,
    });
  });

  it("leaves out a runtime of zero, which means it is not known", () => {
    expect(filmToSave({ ...demoFilms[0], runtime: 0 }).runtime).toBeUndefined();
  });
});

describe("addSaved, removeSaved and hasSaved", () => {
  const film = { filmId: "orbit", title: "Orbit", inCatalogue: true };

  it("adds a film with the moment it was saved, without changing the list it was given", () => {
    const before: SavedFilm[] = [];
    const after = addSaved(before, film, "2026-05-01T08:00:00.000Z");
    expect(after).toEqual([{ ...film, savedAt: "2026-05-01T08:00:00.000Z" }]);
    expect(before).toEqual([]);
  });

  it("does not add a film twice, and hands back the same list", () => {
    const list = [saved("orbit")];
    expect(addSaved(list, film, "2026-05-01T08:00:00.000Z")).toBe(list);
  });

  it("knows a film saved from a crew screen and from its own page as one film, by its TMDB id", () => {
    const list = [saved(idWithoutPage(42), { tmdbId: 42, inCatalogue: false })];
    expect(hasSaved(list, { filmId: "ours", tmdbId: 42 })).toBe(true);
    expect(hasSaved(list, { filmId: "ours", tmdbId: 43 })).toBe(false);
    expect(hasSaved(list, { filmId: "ours" })).toBe(false);
    expect(removeSaved(list, { filmId: "ours", tmdbId: 42 })).toEqual([]);
  });

  it("removes one film and keeps the rest", () => {
    expect(idsOf(removeSaved([saved("a"), saved("b"), saved("c")], { filmId: "b" }))).toEqual(["a", "c"]);
  });

  it("hands back the same list when the film to remove is not on it", () => {
    const list = [saved("a")];
    expect(removeSaved(list, { filmId: "b" })).toBe(list);
  });

  it("takes no more films once the list is full", () => {
    const full = Array.from({ length: SAVED_FILMS_MAX }, (_, index) => saved(`film-${index}`));
    expect(addSaved(full, film, "2026-05-01T08:00:00.000Z")).toBe(full);
    expect(addSaved(full.slice(1), film, "2026-05-01T08:00:00.000Z")).toHaveLength(SAVED_FILMS_MAX);
  });
});

describe("parseSaved", () => {
  it("reads back a list as it was written", () => {
    const list = [
      saved("b", { savedAt: "2026-02-01T10:00:00.000Z", runtime: 95, poster: "https://image.tmdb.org/t/p/w500/b.jpg" }),
      saved(idWithoutPage(9), { inCatalogue: false, tmdbId: 9, year: undefined, releaseDate: "2027-03-14" }),
    ];
    expect(parseSaved(JSON.stringify(list))).toEqual(list);
  });

  it("gives an empty list for nothing, for text that is not JSON, and for JSON that is not a list", () => {
    expect(parseSaved(null)).toEqual([]);
    expect(parseSaved("")).toEqual([]);
    expect(parseSaved("{not json")).toEqual([]);
    expect(parseSaved('{"films":[]}')).toEqual([]);
    expect(parseSaved('"orbit"')).toEqual([]);
  });

  it("drops only the entries that are not saved films", () => {
    const entries = [
      saved("good"),
      { filmId: "no-date", title: "No date", inCatalogue: true },
      { ...saved("bad-date"), savedAt: "yesterday" },
      { ...saved("bad-release"), releaseDate: "March 2027" },
      { ...saved("bad-runtime"), runtime: -5 },
      { ...saved("bad-poster"), poster: "https://example.com/a.jpg" },
      { ...saved("bad-color"), accent: "red; background: url(x)" },
      null,
      "orbit",
    ];
    expect(idsOf(parseSaved(JSON.stringify(entries)))).toEqual(["good"]);
  });

  it("reads an entry from before the optional details existed", () => {
    const old = { filmId: "orbit", savedAt: "2025-01-01T10:00:00.000Z", title: "Orbit", inCatalogue: true };
    expect(parseSaved(JSON.stringify([old]))).toEqual([old]);
  });

  it("ignores details it does not know", () => {
    expect(parseSaved(JSON.stringify([{ ...saved("a"), mood: "slow" }]))).toEqual([saved("a")]);
  });

  it("keeps a film once when it is in the text twice", () => {
    expect(idsOf(parseSaved(JSON.stringify([saved("a"), saved("a")])))).toEqual(["a"]);
  });

  it("keeps only the newest saved films when there are more than the list may hold", () => {
    // Film 0 was saved first, so it is the one that falls off.
    const tooMany = Array.from({ length: SAVED_FILMS_MAX + 1 }, (_, index) =>
      saved(`film-${index}`, { savedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString() }),
    );
    const kept = parseSaved(JSON.stringify(tooMany));
    expect(kept).toHaveLength(SAVED_FILMS_MAX);
    expect(kept[0].filmId).toBe(`film-${SAVED_FILMS_MAX}`);
    expect(idsOf(kept)).not.toContain("film-0");
  });
});

describe("orderSaved", () => {
  const list = [
    saved("old-long", { savedAt: "2026-01-01T10:00:00.000Z", runtime: 180, year: 1975 }),
    saved("new-short", { savedAt: "2026-03-01T10:00:00.000Z", runtime: 80, year: 2020 }),
    saved("mid-unknown", { savedAt: "2026-02-01T10:00:00.000Z", runtime: undefined, year: undefined }),
  ];

  it("puts the newest saved first", () => {
    expect(idsOf(orderSaved(list, "saved"))).toEqual(["new-short", "mid-unknown", "old-long"]);
  });

  it("puts the shortest first, and a film with no known runtime last", () => {
    expect(idsOf(orderSaved(list, "runtime"))).toEqual(["new-short", "old-long", "mid-unknown"]);
  });

  it("puts the newest year first, and a film with no known year last", () => {
    expect(idsOf(orderSaved(list, "year"))).toEqual(["new-short", "old-long", "mid-unknown"]);
  });

  it("keeps films that tie newest saved first", () => {
    const tied = [
      saved("first", { savedAt: "2026-01-01T10:00:00.000Z", runtime: 100 }),
      saved("second", { savedAt: "2026-01-02T10:00:00.000Z", runtime: 100 }),
    ];
    expect(idsOf(orderSaved(tied, "runtime"))).toEqual(["second", "first"]);
    expect(idsOf(orderSaved(tied, "year"))).toEqual(["second", "first"]);
  });

  it("leaves the list it was given alone", () => {
    orderSaved(list, "runtime");
    expect(idsOf(list)).toEqual(["old-long", "new-short", "mid-unknown"]);
  });
});

describe("isReleased and splitByRelease", () => {
  const today = "2027-03-14";

  it("counts a film as out on its release day, and not the day before", () => {
    expect(isReleased({ releaseDate: "2027-03-14" }, today)).toBe(true);
    expect(isReleased({ releaseDate: "2027-03-15" }, today)).toBe(false);
    expect(isReleased({ releaseDate: "2027-03-15" }, "2027-03-15")).toBe(true);
  });

  it("goes by the release date before the year", () => {
    expect(isReleased({ releaseDate: "2027-12-01", year: 2027 }, today)).toBe(false);
  });

  it("takes a film with a year and no date as out, and a film with neither as still to come", () => {
    expect(isReleased({ year: 1994 }, today)).toBe(true);
    expect(isReleased({}, today)).toBe(false);
  });

  it("keeps the films that are out in the order given, and the rest soonest first with undated last", () => {
    const list = [
      saved("undated", { year: undefined }),
      saved("out-b"),
      saved("later", { year: undefined, releaseDate: "2028-01-01" }),
      saved("out-a", { releaseDate: "2027-03-14" }),
      saved("sooner", { year: undefined, releaseDate: "2027-03-15" }),
    ];
    const { released, upcoming } = splitByRelease(list, today);
    expect(idsOf(released)).toEqual(["out-b", "out-a"]);
    expect(idsOf(upcoming)).toEqual(["sooner", "later", "undated"]);
  });

  it("moves a film to the main list once its day arrives, with nothing else changed", () => {
    const list = [saved("soon", { releaseDate: "2027-03-15" })];
    expect(idsOf(splitByRelease(list, "2027-03-14").upcoming)).toEqual(["soon"]);
    expect(idsOf(splitByRelease(list, "2027-03-15").released)).toEqual(["soon"]);
  });
});

describe("the tonight pick", () => {
  const short = saved("short", { runtime: 89 });
  const ninety = saved("ninety", { runtime: 90 });
  const twoHours = saved("two-hours", { runtime: 120 });
  const long = saved("long", { runtime: 121 });
  const unknown = saved("unknown", { runtime: undefined });
  const all = [short, ninety, twoHours, long, unknown];

  // Stands in for Math.random, giving the same numbers every time.
  const always = (value: number) => () => value;

  it("fits a film to the time at the limits", () => {
    expect(all.filter((film) => fitsTonight(film, "short"))).toEqual([short]);
    expect(all.filter((film) => fitsTonight(film, "medium"))).toEqual([short, ninety, twoHours]);
    expect(all.filter((film) => fitsTonight(film, "any"))).toEqual(all);
  });

  it("offers a film with no known runtime only under any length", () => {
    expect(pickForTonight([unknown], "short", always(0))).toBeNull();
    expect(pickForTonight([unknown], "medium", always(0))).toBeNull();
    expect(pickForTonight([unknown], "any", always(0))).toBe(unknown);
  });

  it("picks by the random number, from the first film that fits to the last", () => {
    expect(pickForTonight(all, "medium", always(0))).toBe(short);
    expect(pickForTonight(all, "medium", always(0.5))).toBe(ninety);
    expect(pickForTonight(all, "medium", always(0.999))).toBe(twoHours);
    expect(pickForTonight(all, "any", always(0.999))).toBe(unknown);
  });

  it("stays inside the list even when the random number is exactly 1", () => {
    expect(pickForTonight(all, "medium", always(1))).toBe(twoHours);
  });

  it("gives null when nothing fits", () => {
    expect(pickForTonight([long], "short", always(0))).toBeNull();
    expect(pickForTonight([], "any", always(0))).toBeNull();
  });

  it("never picks the same film twice in a row while another fits", () => {
    for (const random of [0, 0.3, 0.6, 0.999]) {
      let last: SavedFilm | null = null;
      for (let draw = 0; draw < 20; draw++) {
        const next = pickForTonight(all, "medium", always(random), last?.filmId);
        expect(next?.filmId).not.toBe(last?.filmId);
        last = next;
      }
    }
  });

  it("picks the same film again when it is the only one that fits", () => {
    expect(pickForTonight(all, "short", always(0.5), "short")).toBe(short);
  });

  it("counts the films that fit", () => {
    expect(countFitting(all, "short")).toBe(1);
    expect(countFitting(all, "medium")).toBe(3);
    expect(countFitting(all, "any")).toBe(5);
  });
});

describe("formatReleaseDate", () => {
  it("writes the day out", () => {
    expect(formatReleaseDate("2027-03-14")).toBe("14 March 2027");
    expect(formatReleaseDate("2026-12-01")).toBe("1 December 2026");
  });
});

describe("localDay", () => {
  it("gives the day on the person's own calendar, with two digits for month and day", () => {
    expect(localDay(new Date(2027, 2, 4, 23, 59))).toBe("2027-03-04");
    expect(localDay(new Date(2026, 11, 22, 0, 0))).toBe("2026-12-22");
  });
});

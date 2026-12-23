import { describe, expect, it } from "vitest";
import {
  FILM_PLACE_MAX_CHARS,
  FILMS_MAX_PAGES,
  FILMS_PAGE_SIZE,
  RUNTIME_LONG_OVER_MINUTES,
  RUNTIME_SHORT_UNDER_MINUTES,
  SEARCH_MAX_CHARS,
} from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import {
  countriesOf,
  filmQuerySchema,
  filmsAddress,
  genresOf,
  isFiltered,
  languagesOf,
  queryFilms,
  runtimeRangeOf,
  runtimeRangesOf,
  shownScoreOf,
  showsLayers,
} from "./query";
import type { Film, FilmDetails } from "./types";

const defaults = filmQuerySchema.parse({});
const titles = (films: Film[]) => films.map((film) => film.title);

const noDetails: FilmDetails = {
  cinematography: [],
  editing: [],
  music: [],
  writing: [],
  cast: [],
  countries: [],
  language: "",
  originalTitle: "",
};

/** A made-up film for the filter tests. Without countries and a language it has no details, like a demo film. */
function film(title: string, runtime: number, countries?: string[], language = ""): Film {
  const details = countries ? { ...noDetails, countries, language } : undefined;
  return { ...demoFilms[0], id: title, title, runtime, details };
}

const placed = [
  film("Salt Road", 84, ["France", "Belgium"], "French"),
  film("Paper Lanterns", 121, ["Japan"], "Japanese"),
  film("The Long Field", 192, ["France"], "French"),
  film("Night Ferry", 101, ["Japan", "France"], "Japanese"),
  film("Unplaced", 110, [], ""),
  film("Demo Only", 95),
];

describe("filmQuerySchema", () => {
  it("falls back to defaults when nothing is given", () => {
    expect(defaults).toEqual({
      q: "",
      sort: "popular",
      genre: "",
      country: "",
      language: "",
      runtime: "",
      page: 1,
    });
  });

  it("falls back to defaults for bad values instead of failing", () => {
    const query = filmQuerySchema.parse({
      sort: "sideways",
      page: "-3",
      q: ["a", "b"],
      country: ["France", "Japan"],
      language: "x".repeat(FILM_PLACE_MAX_CHARS + 1),
      runtime: "endless",
    });
    expect(query).toEqual(defaults);
  });

  it("reads a country, a language, and a runtime range", () => {
    const query = filmQuerySchema.parse({ country: " France ", language: "French", runtime: "long" });
    expect(query).toMatchObject({ country: "France", language: "French", runtime: "long" });
  });

  it("takes each runtime range and nothing else", () => {
    for (const runtime of ["short", "feature", "long", ""]) {
      expect(filmQuerySchema.parse({ runtime }).runtime).toBe(runtime);
    }
    for (const runtime of ["Short", "90", 90, null, ["long"]]) {
      expect(filmQuerySchema.parse({ runtime }).runtime).toBe("");
    }
  });

  it("stops at the last page there is", () => {
    expect(filmQuerySchema.parse({ page: String(FILMS_MAX_PAGES) }).page).toBe(FILMS_MAX_PAGES);
    expect(filmQuerySchema.parse({ page: String(FILMS_MAX_PAGES + 1) }).page).toBe(1);
  });

  it("reads the page number from text", () => {
    expect(filmQuerySchema.parse({ page: "3" }).page).toBe(3);
  });
});

describe("queryFilms", () => {
  it("returns every film, the one with the most ratings first, by default", () => {
    const { films, total } = queryFilms(demoFilms, defaults);
    expect(total).toBe(12);
    expect(films[0].ratingCount).toBe(Math.max(...demoFilms.map((film) => film.ratingCount)));
  });

  it("sorts highest rated first", () => {
    expect(queryFilms(demoFilms, { ...defaults, sort: "everyone" }).films[0].title).toBe("Red Kite Summer");
  });

  it("cuts a page to the size it is given", () => {
    expect(queryFilms(demoFilms, defaults, 5).films).toHaveLength(5);
    expect(queryFilms(demoFilms, { ...defaults, page: 2 }, 5).films).toHaveLength(10);
  });

  it("searches titles without caring about capitals", () => {
    expect(titles(queryFilms(demoFilms, { ...defaults, q: "MOTEL" }).films)).toEqual(["Low Tide Motel"]);
  });

  it("searches directors", () => {
    expect(titles(queryFilms(demoFilms, { ...defaults, q: "tanemura" }).films)).toEqual(["Red Kite Summer"]);
  });

  it("filters by genre", () => {
    const { films } = queryFilms(demoFilms, { ...defaults, genre: "Horror" });
    expect(titles(films).sort()).toEqual(["Eleven Stairs", "Hollow Creek"]);
  });

  it("sorts newest first", () => {
    expect(queryFilms(demoFilms, { ...defaults, sort: "newest" }).films[0].title).toBe("Low Tide Motel");
  });

  it("sorts by title", () => {
    expect(queryFilms(demoFilms, { ...defaults, sort: "title" }).films[0].title).toBe("A Quiet Orbit");
  });

  it("returns nothing when no film matches", () => {
    expect(queryFilms(demoFilms, { ...defaults, q: "zzz" })).toEqual({ films: [], total: 0 });
  });

  it("shows one page at first and more with each page", () => {
    const many: Film[] = Array.from({ length: FILMS_PAGE_SIZE * 2 + 5 }, (_, i) => ({
      ...demoFilms[0],
      id: `film-${i}`,
    }));
    expect(queryFilms(many, defaults).films).toHaveLength(FILMS_PAGE_SIZE);
    expect(queryFilms(many, { ...defaults, page: 2 }).films).toHaveLength(FILMS_PAGE_SIZE * 2);
    expect(queryFilms(many, { ...defaults, page: 3 }).films).toHaveLength(many.length);
    expect(queryFilms(many, defaults).total).toBe(many.length);
  });
});

describe("queryFilms with a forgiving search", () => {
  /** A made-up film with its own director, score and year, for the ordering tests. */
  function scored(title: string, director: string, everyoneScore: number, year: number): Film {
    return { ...demoFilms[0], id: title, title, director, everyoneScore, year };
  }

  const shelf = [
    scored("Harbour Lights", "Ines Kite", 4.9, 2001),
    scored("Paper Kites", "Odile Marchetti", 4.8, 2002),
    scored("Kitefall", "Tomas Brandt", 3.1, 2003),
    scored("Kite", "Lena Voss", 2.0, 2004),
    scored("The Kite", "Sora Lindqvist", 2.5, 2005),
    scored("Skite", "Noor Abbasi", 4.7, 2006),
    scored("Café Müller & Sons", "Bruno Halvorsen", 3.0, 2007),
  ];

  it("puts better matches first, whatever their scores", () => {
    expect(titles(queryFilms(shelf, { ...defaults, q: "kite", sort: "everyone" }).films)).toEqual([
      "The Kite", // exact, and rated above the other exact match
      "Kite", // exact
      "Kitefall", // title starts with it
      "Paper Kites", // a word in the title starts with it
      "Skite", // title contains it
      "Harbour Lights", // the director matches
    ]);
  });

  it("keeps the chosen sort among films that match equally well", () => {
    const newest = titles(queryFilms(shelf, { ...defaults, q: "kite", sort: "newest" }).films);
    expect(newest.slice(0, 3)).toEqual(["The Kite", "Kite", "Kitefall"]);
    const byTitle = titles(queryFilms(shelf, { ...defaults, q: "kite", sort: "title" }).films);
    expect(byTitle.slice(0, 3)).toEqual(["Kite", "The Kite", "Kitefall"]);
  });

  it("puts a typo match after every plain match", () => {
    const found = titles(queryFilms(shelf, { ...defaults, q: "kites" }).films);
    expect(found[0]).toBe("Paper Kites");
    // "Kite" is one letter away. "Kitefall" and "Skite" are too far from "kites".
    expect(found.slice(1).sort()).toEqual(["Harbour Lights", "Kite", "The Kite"]);
  });

  it("finds films despite typos, missing accents, and missing punctuation", () => {
    expect(titles(queryFilms(shelf, { ...defaults, q: "harbor lihgts" }).films)).toEqual(["Harbour Lights"]);
    expect(titles(queryFilms(shelf, { ...defaults, q: "cafe muller and sons" }).films)).toEqual([
      "Café Müller & Sons",
    ]);
    expect(titles(queryFilms(shelf, { ...defaults, q: "marcheti" }).films)).toEqual(["Paper Kites"]);
  });

  it("still applies the filters to what the search finds", () => {
    const films = [film("Salt Road", 84, ["France"], "French"), film("Salt Roads", 120, ["Japan"], "Japanese")];
    expect(queryFilms(films, { ...defaults, q: "slat road" }).total).toBe(2);
    const found = queryFilms(films, { ...defaults, q: "slat road", country: "Japan" });
    expect(titles(found.films)).toEqual(["Salt Roads"]);
  });

  it("shows every film for an empty search and none for one of only punctuation", () => {
    expect(queryFilms(shelf, { ...defaults, q: "" }).total).toBe(shelf.length);
    expect(queryFilms(shelf, { ...defaults, q: "?!" }).total).toBe(0);
  });

  it("drops a search longer than the limit, like any bad value in the address", () => {
    expect(filmQuerySchema.parse({ q: "k".repeat(SEARCH_MAX_CHARS + 1) }).q).toBe("");
    expect(filmQuerySchema.parse({ q: "   " }).q).toBe("");
    const longest = filmQuerySchema.parse({ q: "k".repeat(SEARCH_MAX_CHARS) });
    expect(queryFilms(shelf, longest).total).toBe(0);
  });
});

describe("queryFilms with country, language, and runtime", () => {
  const found = (query: Partial<typeof defaults>) =>
    titles(queryFilms(placed, { ...defaults, sort: "title", ...query }).films);

  it("shows every film, with or without details, when no filter is set", () => {
    expect(found({})).toHaveLength(placed.length);
  });

  it("filters by country, matching any of a film's countries", () => {
    expect(found({ country: "France" })).toEqual(["Night Ferry", "Salt Road", "The Long Field"]);
    expect(found({ country: "Belgium" })).toEqual(["Salt Road"]);
  });

  it("filters by language", () => {
    expect(found({ language: "Japanese" })).toEqual(["Night Ferry", "Paper Lanterns"]);
  });

  it("filters by runtime, for films with and without details", () => {
    expect(found({ runtime: "short" })).toEqual(["Salt Road"]);
    expect(found({ runtime: "feature" })).toEqual(["Demo Only", "Night Ferry", "Paper Lanterns", "Unplaced"]);
    expect(found({ runtime: "long" })).toEqual(["The Long Field"]);
  });

  it("leaves out films without details when a country or language is set", () => {
    expect(found({ country: "Japan" })).not.toContain("Demo Only");
    expect(found({ language: "French" })).not.toContain("Demo Only");
    expect(found({ language: "French" })).not.toContain("Unplaced");
  });

  it("needs a film to pass every filter that is set", () => {
    expect(found({ country: "France", language: "Japanese" })).toEqual(["Night Ferry"]);
    expect(found({ country: "France", runtime: "long" })).toEqual(["The Long Field"]);
    expect(found({ country: "France", language: "French", runtime: "short" })).toEqual(["Salt Road"]);
    expect(found({ country: "Japan", language: "French" })).toEqual([]);
  });

  it("works together with search", () => {
    expect(found({ q: "ferry", country: "Japan" })).toEqual(["Night Ferry"]);
    expect(found({ q: "ferry", runtime: "long" })).toEqual([]);
  });

  it("matches nothing for a country or language no film has", () => {
    expect(found({ country: "Atlantis" })).toEqual([]);
    expect(found({ language: "Klingon" })).toEqual([]);
  });
});

describe("runtimeRangeOf", () => {
  it("counts the limits themselves as feature length", () => {
    expect(runtimeRangeOf(RUNTIME_SHORT_UNDER_MINUTES - 1)).toBe("short");
    expect(runtimeRangeOf(RUNTIME_SHORT_UNDER_MINUTES)).toBe("feature");
    expect(runtimeRangeOf(RUNTIME_LONG_OVER_MINUTES)).toBe("feature");
    expect(runtimeRangeOf(RUNTIME_LONG_OVER_MINUTES + 1)).toBe("long");
  });

  it("puts a film with no known runtime in no range", () => {
    expect(runtimeRangeOf(0)).toBe("");
    expect(runtimeRangeOf(Number.NaN)).toBe("");
  });

  it("filters films exactly at the limits as feature length", () => {
    const edges = [
      film("Just under", RUNTIME_SHORT_UNDER_MINUTES - 1),
      film("Lower limit", RUNTIME_SHORT_UNDER_MINUTES),
      film("Upper limit", RUNTIME_LONG_OVER_MINUTES),
      film("Just over", RUNTIME_LONG_OVER_MINUTES + 1),
      film("Unknown", 0),
    ];
    const found = (runtime: "short" | "feature" | "long") =>
      titles(queryFilms(edges, { ...defaults, sort: "title", runtime }).films);
    expect(found("short")).toEqual(["Just under"]);
    expect(found("feature")).toEqual(["Lower limit", "Upper limit"]);
    expect(found("long")).toEqual(["Just over"]);
  });
});

describe("countriesOf and languagesOf", () => {
  it("lists each country once, in alphabetical order", () => {
    expect(countriesOf(placed)).toEqual(["Belgium", "France", "Japan"]);
  });

  it("lists each language once, in alphabetical order, without the unknown one", () => {
    expect(languagesOf(placed)).toEqual(["French", "Japanese"]);
  });

  it("is empty when no film has details", () => {
    expect(countriesOf(demoFilms)).toEqual([]);
    expect(languagesOf(demoFilms)).toEqual([]);
  });
});

describe("runtimeRangesOf", () => {
  it("lists only the ranges that have a film, shortest first", () => {
    expect(runtimeRangesOf(placed)).toEqual(["short", "feature", "long"]);
    expect(runtimeRangesOf([film("Long", 200), film("Middling", 100)])).toEqual(["feature", "long"]);
    expect(runtimeRangesOf([film("Unknown", 0)])).toEqual([]);
  });
});

describe("isFiltered", () => {
  it("is false for the plain page, whatever the sort or page", () => {
    expect(isFiltered(defaults)).toBe(false);
    expect(isFiltered({ ...defaults, sort: "newest", page: 2 })).toBe(false);
  });

  it("is true when a search or any filter is set", () => {
    expect(isFiltered({ ...defaults, q: "tide" })).toBe(true);
    expect(isFiltered({ ...defaults, genre: "Drama" })).toBe(true);
    expect(isFiltered({ ...defaults, country: "France" })).toBe(true);
    expect(isFiltered({ ...defaults, language: "French" })).toBe(true);
    expect(isFiltered({ ...defaults, runtime: "short" })).toBe(true);
  });
});

describe("showsLayers", () => {
  it("is true for the page as it opens, and stays true while more films are shown", () => {
    expect(showsLayers(defaults)).toBe(true);
    expect(showsLayers({ ...defaults, page: 3 })).toBe(true);
    expect(showsLayers(filmQuerySchema.parse({ q: "   " }))).toBe(true);
  });

  it("is false as soon as anything is typed or chosen, so the films that fit take the layers' place", () => {
    expect(showsLayers({ ...defaults, q: "tide" })).toBe(false);
    expect(showsLayers({ ...defaults, genre: "Drama" })).toBe(false);
    expect(showsLayers({ ...defaults, country: "FR" })).toBe(false);
    expect(showsLayers({ ...defaults, language: "fr" })).toBe(false);
    expect(showsLayers({ ...defaults, runtime: "long" })).toBe(false);
    for (const sort of ["everyone", "newest", "title"] as const) expect(showsLayers({ ...defaults, sort })).toBe(false);
  });
});

describe("genresOf", () => {
  it("lists each genre once, in alphabetical order", () => {
    expect(genresOf(demoFilms)).toEqual(["Comedy", "Coming of age", "Drama", "Horror", "Romance", "Sci-fi", "Thriller"]);
  });
});

describe("filmsAddress", () => {
  it("is the plain page when everything is the default", () => {
    expect(filmsAddress(defaults)).toBe("/films");
  });

  it("keeps only what differs from the defaults", () => {
    expect(filmsAddress({ ...defaults, q: "low tide", sort: "newest" })).toBe("/films?q=low+tide&sort=newest");
    expect(filmsAddress({ ...defaults, genre: "Drama", page: 2 })).toBe("/films?genre=Drama&page=2");
    expect(filmsAddress({ ...defaults, country: "South Korea", language: "Korean", runtime: "long" })).toBe(
      "/films?country=South+Korea&language=Korean&runtime=long",
    );
  });

  it("reads back to the same query", () => {
    const query = {
      q: "a & b",
      sort: "title",
      genre: "Sci-fi",
      country: "Côte d’Ivoire",
      language: "French",
      runtime: "feature",
      page: 3,
    } as const;
    const params = new URL(filmsAddress(query), "http://x").searchParams;
    expect(filmQuerySchema.parse(Object.fromEntries(params))).toEqual(query);
  });
});

describe("ordering films nobody has rated here", () => {
  // Three real films with no ratings here, as the development films are served (lib/films/dev.ts).
  const unrated = (title: string, average: number, votes: number): Film => ({
    ...demoFilms[0],
    id: title,
    title,
    everyoneScore: 0,
    ratingCount: 0,
    tmdbRating: { average, votes },
  });
  const films = [unrated("Middle", 7, 900), unrated("Best", 9, 300), unrated("Most seen", 5, 5000)];

  it("puts the highest rated first by the score each film shows, which is TMDB's average", () => {
    expect(shownScoreOf(films[1])).toBe(4.5);
    expect(titles(queryFilms(films, { ...defaults, sort: "everyone" }).films)).toEqual(["Best", "Middle", "Most seen"]);
  });

  it("puts the most voted on TMDB first for popular, when no film has more ratings here", () => {
    expect(titles(queryFilms(films, defaults).films)).toEqual(["Most seen", "Middle", "Best"]);
  });

  it("keeps made-up films, which have neither, in the order they came in", () => {
    const madeUp = demoFilms.map((film) => ({ ...film, everyoneScore: 0, ratingCount: 0 }));
    expect(queryFilms(madeUp, { ...defaults, sort: "everyone" }).films).toEqual(madeUp);
    expect(queryFilms(madeUp, defaults).films).toEqual(madeUp);
  });
});

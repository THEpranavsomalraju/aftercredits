import { cacheLife } from "next/cache";
import {
  DEFAULT_ACCENT,
  FILM_CHOICES_CACHE,
  FILMS_BROWSE_CACHE,
  FILMS_MAX_PAGES,
  FILMS_NOW_CACHE,
  FILMS_SEARCH_CACHE,
  SEARCH_DIRECTOR_FILMS_MAX,
  SEARCH_DIRECTOR_MIN_CHARS,
  SEARCH_DIRECTORS_MAX,
  TMDB_MAX_PAGE,
  TMDB_PAGE_SIZE,
  TMDB_POSTER_SIZE,
} from "@/lib/config";
import { isLiveSite } from "@/lib/env";
import { tmdbGet, tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import {
  browsePath,
  COUNTRIES_PATH,
  GENRES_PATH,
  LANGUAGES_PATH,
  NOW_PLAYING_PATH,
  personFilmsPath,
  personSearchPath,
  titleSearchPath,
  toCountryChoices,
  toDirectedFilms,
  toFilmPage,
  toFoundPeople,
  toGenres,
  toLanguageChoices,
  WIDELY_WATCHED_PATH,
  type Choice,
  type TmdbFilmPage,
  type TmdbFilters,
  type TmdbListedFilm,
  type TmdbOrder,
} from "@/lib/tmdb/lists";
import { getDevFilms } from "./dev";
import { normalise } from "./match";
import { countriesOf, genresOf, isFiltered, languagesOf, queryFilms, RUNTIME_RANGES, runtimeRangesOf, type FilmQuery, type RuntimeRange } from "./query";
import type { Film, ListedFilm } from "./types";

// The one place films are looked for. The Films page, the log window, the film pickers (favourites and
// double bills) and the import's "find it yourself" search all ask findFilms below.
//
// With a TMDB token every question is answered by TMDB, over every film it has, on the live site too.
// With no token, a laptop gets the made-up demo films, and the live site gets a failure: a made-up film
// must never show there. Server only: it uses the secret token.

/** What a search found, or `ok: false` when TMDB could not be asked. */
export type FoundFilms =
  | {
      ok: true;
      /** Every film up to the page asked for, already in order. */
      films: ListedFilm[];
      /** True when "Show more" would add films. */
      more: boolean;
      /** How many films match in all. Null when it is not known, which is always so for TMDB's films. */
      total: number | null;
      /** True when the films are TMDB's. Its notice then goes on the page. */
      fromTmdb: boolean;
    }
  | { ok: false };

/**
 * The films for what a person typed and chose, up to the page they asked for.
 *
 * - A search finds films by title, and the films of a director of that name. TMDB's search cannot be
 *   narrowed or sorted, so the filters and the sort wait until the search is empty.
 * - With a filter, or a sort the person chose, TMDB lists every film that fits.
 * - With nothing chosen it is the films that matter now: see filmsNow.
 *
 * A film that is also one of the development films keeps that film's id, so it has one page and one log.
 * Every other film goes by "tmdb-" and its TMDB id, which getFilm in lib/films/source.ts opens.
 *
 * "pageSize" is how many films one page holds: the Films page and the film pickers differ.
 */
export async function findFilms(query: FilmQuery, pageSize: number): Promise<FoundFilms> {
  if (tmdbToken() === "") {
    if (isLiveSite()) return { ok: false };
    const { films, total } = queryFilms(await getDevFilms(), query, pageSize);
    return { ok: true, films: films.map(toListedFilm), more: films.length < total, total, fromTmdb: false };
  }

  const wanted = query.page * pageSize;
  try {
    const found = await tmdbFilms(query, wanted);
    const ours = await ourFilmsByTmdbId();
    return {
      ok: true,
      films: found.films.map((film) => ours.get(film.tmdbId) ?? fromTmdb(film)),
      more: found.more && query.page < FILMS_MAX_PAGES,
      total: null,
      fromTmdb: true,
    };
  } catch (error) {
    console.warn("Could not load films from TMDB.", error);
    return { ok: false };
  }
}

function toListedFilm(film: Film): ListedFilm {
  const { id, title, year, director, accent, poster, tmdbId } = film;
  return { id, title, year, director, accent, poster, tmdbId };
}

/** A film from a TMDB list as a page shows it, under "tmdb-" and its TMDB id. */
export function fromTmdb(film: TmdbListedFilm): ListedFilm {
  return {
    id: `tmdb-${film.tmdbId}`,
    tmdbId: film.tmdbId,
    title: film.title,
    year: film.year,
    director: "",
    accent: DEFAULT_ACCENT,
    ...(film.posterPath && { poster: tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) }),
  };
}

/** The development films by their TMDB ids. None on the live site, where every film goes by its TMDB id. */
export async function ourFilmsByTmdbId(): Promise<Map<number, ListedFilm>> {
  const ours = new Map<number, ListedFilm>();
  if (isLiveSite()) return ours;
  for (const film of await getDevFilms()) {
    if (film.tmdbId !== undefined) ours.set(film.tmdbId, toListedFilm(film));
  }
  return ours;
}

/** Some films from TMDB, in order, and whether there are more behind them. */
type Found = { films: TmdbListedFilm[]; more: boolean };

async function tmdbFilms(query: FilmQuery, wanted: number): Promise<Found> {
  if (query.q !== "") return searchFor(query.q, wanted);
  if (isFiltered(query) || query.sort !== "popular") return browse(query, wanted);
  return filmsNow(wanted);
}

/**
 * The films that matter now, for the Films page before anything is typed or chosen: films in cinemas and
 * films widely watched this week, turn and turn about, then the most widely seen films there are.
 */
async function filmsNow(wanted: number): Promise<Found> {
  const [inCinemas, widelyWatched] = await Promise.all([
    cachedFilmPage(NOW_PLAYING_PATH, "now"),
    cachedFilmPage(WIDELY_WATCHED_PATH, "now"),
  ]);
  const now = eachOnce(takeTurns(inCinemas.films, widelyWatched.films));
  if (now.length > wanted) return { films: now.slice(0, wanted), more: true };

  const seen = await firstPages(wanted, (page) => cachedBrowsePage({}, "seen", page));
  return upTo(wanted, eachOnce([...now, ...seen.films]), seen.more);
}

/** Every film TMDB has that fits the filters, in the chosen order. */
async function browse(query: FilmQuery, wanted: number): Promise<Found> {
  const filters = await tmdbFiltersOf(query);
  const order = query.sort === "everyone" ? "rated" : query.sort;
  const found = await firstPages(wanted, (page) => cachedBrowsePage(filters, order, page));
  return upTo(wanted, eachOnce(found.films), found.more);
}

/** The filters as TMDB takes them. A genre, country or language TMDB does not have narrows nothing. */
async function tmdbFiltersOf(query: FilmQuery): Promise<TmdbFilters> {
  if (!isFiltered(query)) return {};
  const lists = await cachedChoiceLists();
  return {
    genreId: lists.genres.find((genre) => genre.name === query.genre)?.id,
    country: lists.countries.find((country) => country.value === query.country)?.value,
    language: lists.languages.find((language) => language.value === query.language)?.value,
    ...(query.runtime !== "" && { runtime: query.runtime }),
  };
}

/**
 * A search of every film on TMDB, by title and by director's name.
 *
 * The titles are in TMDB's own order. When a director of that name has a film better known than the
 * first title, the search was for the director, and their films come first: "tarkovsky" opens with
 * Stalker and not with a documentary about him. Otherwise their films follow the first page of titles.
 */
async function searchFor(typed: string, wanted: number): Promise<Found> {
  const [titles, directed] = await Promise.all([
    firstPages(wanted, (page) => cachedFilmPage(titleSearchPath(typed, page), "search")),
    // The directors are an extra. When they cannot be asked for, the titles still show.
    typed.length >= SEARCH_DIRECTOR_MIN_CHARS ? cachedDirectedFilms(typed).catch(() => []) : [],
  ]);

  const directorMeant = directed.length > 0 && directed[0].votes > (titles.firstPage[0]?.votes ?? 0);
  const inOrder = directorMeant ? [...directed, ...titles.films] : [...titles.firstPage, ...directed, ...titles.films];
  return upTo(wanted, eachOnce(inOrder), titles.more);
}

/** True when every word typed starts a different word of the name: "tark" and "andrei tarkovsky" both find Andrei Tarkovsky. */
export function nameMatches(typed: string, name: string): boolean {
  const words = normalise(name).split(" ");
  return normalise(typed)
    .split(" ")
    .every((start) => {
      const at = words.findIndex((word) => word.startsWith(start));
      if (at === -1) return false;
      words.splice(at, 1);
      return true;
    });
}

/**
 * The first pages of a TMDB list: as many as would hold the films wanted and one more, which tells whether
 * "Show more" has anything to add. They are asked for together.
 */
async function firstPages(
  wanted: number,
  pageOf: (page: number) => Promise<TmdbFilmPage>,
): Promise<Found & { firstPage: TmdbListedFilm[] }> {
  const count = Math.min(Math.ceil((wanted + 1) / TMDB_PAGE_SIZE), TMDB_MAX_PAGE);
  const pages = await Promise.all(Array.from({ length: count }, (_, index) => pageOf(index + 1)));
  // A page TMDB did not fill is its last one, and so are the pages after it.
  const more = count < TMDB_MAX_PAGE && pages.every((page) => page.full);
  return { films: pages.flatMap((page) => page.films), more, firstPage: pages[0].films };
}

/** The first films of a list, and whether there are more: in the list itself, or behind it on TMDB. */
function upTo(wanted: number, films: TmdbListedFilm[], moreBehind: boolean): Found {
  return { films: films.slice(0, wanted), more: films.length > wanted || moreBehind };
}

/** A list with every film in it once, at the place it first appears. */
function eachOnce(films: TmdbListedFilm[]): TmdbListedFilm[] {
  const seen = new Set<number>();
  return films.filter((film) => {
    if (seen.has(film.tmdbId)) return false;
    seen.add(film.tmdbId);
    return true;
  });
}

/** Two lists as one, taking a film from each in turn: a1, b1, a2, b2. The longer list's tail follows. */
function takeTurns<T>(a: T[], b: T[]): T[] {
  const both: T[] = [];
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (index < a.length) both.push(a[index]);
    if (index < b.length) both.push(b[index]);
  }
  return both;
}

/**
 * One page of a TMDB list. Throws when TMDB fails.
 *
 * "use cache" makes Next.js keep the answer, so one busy page is not many requests to TMDB. How long
 * depends on the kind of list: see the numbers in lib/config.ts. A failure throws, and is not kept.
 */
async function cachedFilmPage(path: string, kind: "now" | "search"): Promise<TmdbFilmPage> {
  "use cache";
  cacheLife(kind === "now" ? FILMS_NOW_CACHE : FILMS_SEARCH_CACHE);
  return toFilmPage(await tmdbGet(path, tmdbToken(), "a list of films"));
}

/** One page of a filtered and sorted list, kept the same way. Throws when TMDB fails. */
async function cachedBrowsePage(filters: TmdbFilters, order: TmdbOrder, page: number): Promise<TmdbFilmPage> {
  "use cache";
  cacheLife(FILMS_BROWSE_CACHE);
  // Today's date decides which films are out, for "Newest". It is as old as the kept answer, which is fine.
  const today = new Date().toISOString().slice(0, 10);
  return toFilmPage(await tmdbGet(browsePath(filters, order, today, page), tmdbToken(), "a list of films"));
}

/**
 * The films directed by the first few people TMDB finds for a name, best known first. Throws when TMDB fails.
 * Only people whose name is what was typed count, so a search for a title does not bring in strangers.
 */
async function cachedDirectedFilms(typed: string): Promise<TmdbListedFilm[]> {
  "use cache";
  cacheLife(FILMS_SEARCH_CACHE);
  const token = tmdbToken();
  const people = toFoundPeople(await tmdbGet(personSearchPath(typed), token, "a search for a director"));
  const named = people.filter((person) => nameMatches(typed, person.name));
  // People known for directing first. An actor who also directs is still found when there is room.
  const asked = [...named.filter((person) => person.director), ...named.filter((person) => !person.director)].slice(0, SEARCH_DIRECTORS_MAX);
  const films = await Promise.all(
    asked.map(async (person) => toDirectedFilms(await tmdbGet(personFilmsPath(person.tmdbId), token, `the films of person ${person.tmdbId}`))),
  );
  return films
    .flat()
    .sort((a, b) => b.votes - a.votes)
    .slice(0, SEARCH_DIRECTOR_FILMS_MAX);
}

/** TMDB's genres, countries and languages. Throws when TMDB fails. They rarely change, so they are kept for a long time. */
async function cachedChoiceLists(): Promise<{ genres: { id: number; name: string }[]; countries: Choice[]; languages: Choice[] }> {
  "use cache";
  cacheLife(FILM_CHOICES_CACHE);
  const token = tmdbToken();
  const [genres, countries, languages] = await Promise.all([
    tmdbGet(GENRES_PATH, token, "the genres"),
    tmdbGet(COUNTRIES_PATH, token, "the countries"),
    tmdbGet(LANGUAGES_PATH, token, "the languages"),
  ]);
  return { genres: toGenres(genres), countries: toCountryChoices(countries), languages: toLanguageChoices(languages) };
}

/** What the Films page filters can offer. A filter with nothing to offer is left out. */
export type FilmChoices = {
  genres: Choice[];
  /** Empty for the demo films, which have no country or language. */
  countries: Choice[];
  languages: Choice[];
  runtimes: RuntimeRange[];
  /**
   * False when a search is answered on its own, as TMDB answers it. The filters and the sort then
   * wait while there is a search. True for the demo films, which can be searched and narrowed at once.
   */
  narrowsSearch: boolean;
};

/** The choices for the filters, or null when TMDB could not be asked for them. */
export async function getFilmChoices(): Promise<FilmChoices | null> {
  if (tmdbToken() === "") {
    if (isLiveSite()) return null;
    const films = await getDevFilms();
    const named = (name: string) => ({ value: name, label: name });
    return {
      genres: genresOf(films).map(named),
      countries: countriesOf(films).map(named),
      languages: languagesOf(films).map(named),
      runtimes: runtimeRangesOf(films),
      narrowsSearch: true,
    };
  }

  try {
    const lists = await cachedChoiceLists();
    return {
      genres: lists.genres.map((genre) => ({ value: genre.name, label: genre.name })),
      countries: lists.countries,
      languages: lists.languages,
      runtimes: RUNTIME_RANGES.map((range) => range.value),
      narrowsSearch: false,
    };
  } catch (error) {
    console.warn("Could not load the film filters from TMDB.", error);
    return null;
  }
}

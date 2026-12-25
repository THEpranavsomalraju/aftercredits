import { cacheLife, io } from "next/cache";
import {
  ANNIVERSARY_MIN_VOTES,
  DEFAULT_ACCENT,
  FEATURE_MAX_DIRECTORS,
  FEATURE_MIN_MINUTES,
  FILMS_DIRECTOR_CHECKED,
  FILMS_DIRECTOR_MIN_FEATURES,
  FILMS_DIRECTOR_SHOWN,
  FILMS_IN_CINEMAS_MAX_PAGES,
  FILMS_IN_CINEMAS_REGION,
  FILMS_NOW_CACHE,
  FILMS_PROGRAMME_CACHE,
  FILMS_ROW_SIZE,
  FIRST_VISIT_FILMS,
  FIRST_VISIT_MIN_FILMS,
  HOME_CAROUSEL_SIZE,
  TMDB_LISTED_MIN_VOTES,
  TMDB_POSTER_SIZE,
} from "@/lib/config";
import { JOBS_BY_ROLE, tmdbGet, tmdbImageUrl, tmdbToken, toTmdbFilm, type TmdbFilm } from "@/lib/tmdb/client";
import { posterAccent } from "@/lib/tmdb/poster-color";
import {
  nowPlayingPath,
  personFilmsPath,
  placePath,
  rankedRow,
  toCreditedReleased,
  toDatedFilmPage,
  toDirectedReleased,
  yearPath,
  type TmdbDatedFilm,
} from "@/lib/tmdb/lists";
import { isShowingNow, programmeFor, utcDay, type Programme } from "./programme";
import type { PoolPlace } from "./programme-pools";
import { fromTmdb, ourFilmsByTmdbId } from "./search";
import type { ListedFilm, TmdbRating } from "./types";

// The layers of the Films page: what is in cinemas, and the day's programme (lib/films/programme.ts).
//
// Every film here is one of TMDB's, by its TMDB id, so nothing made up can show: with no TMDB token there are
// no layers at all, on a laptop as on the live site. Server only: it uses the secret token.
//
// Each layer stands alone. When TMDB fails for one, or gives too few films for it, that layer is null and the
// page leaves it out. Nothing is put in its place, and the page never fails because of a layer.
//
// What it costs: "use cache" keeps every answer, so a page whose layers were all drawn before asks TMDB nothing.
// The first view of a day asks once for what is in cinemas, once for the year, once for the place, once for the
// two films of the double bill each, and for the director once for their films and once for each of the films
// checked (FILMS_DIRECTOR_CHECKED at most).

/** The director of the day and their features, oldest first. */
export type DirectorLayer = {
  /** TMDB's id for the person, which /crew/<id> opens. */
  id: number;
  name: string;
  films: ListedFilm[];
  /** True when these are every feature they directed. False when they are only the best known of them. */
  every: boolean;
  /** The years of the first and the last film shown. */
  from: number;
  to: number;
};

/** One film of the double bill: with its director, which the lists do not give, and its runtime in minutes (0 when not known). */
export type BillFilm = ListedFilm & { runtime: number };

export type BillLayer = {
  /** What links the two films. */
  line: string;
  films: [BillFilm, BillFilm];
  /** The two runtimes together, in minutes. 0 when either is not known. */
  minutes: number;
};

export type AnniversaryLayer = { years: Programme["anniversary"]["years"]; year: number; films: ListedFilm[] };

export type PlaceLayer = { place: PoolPlace; films: ListedFilm[] };

export type FilmLayers = {
  inCinemas: ListedFilm[] | null;
  director: DirectorLayer | null;
  bill: BillLayer | null;
  anniversary: AnniversaryLayer | null;
  place: PlaceLayer | null;
};

/**
 * This moment, for a page to ask for the day's layers with. `io()` tells Next.js the clock is about to be read, so
 * the day is the day of the visit and never the day the site was built. Call it under a <Suspense>.
 */
export async function thisMoment(): Promise<Date> {
  await io();
  return new Date();
}

/** The layers for the day a moment falls on, or null on a machine with no TMDB token. */
export async function getFilmLayers(moment: Date): Promise<FilmLayers | null> {
  if (tmdbToken() === "") return null;

  const programme = programmeFor(moment);
  const ours = await ourFilmsByTmdbId();
  const shown = (film: TmdbDatedFilm) => ours.get(film.tmdbId) ?? fromTmdb(film);

  const [inCinemas, director, bill, anniversary, place] = await Promise.all([
    orLeftOut("what is in cinemas", async () => {
      const page = await cachedNowPlaying(FILMS_IN_CINEMAS_REGION, 1);
      return enough(showingOn(programme.date, page.films).filter((film) => film.posterPath !== null)).map(shown);
    }),
    orLeftOut("the director of the day", async () => {
      const directed = await cachedDirected(programme.director.id, programme.date);
      const checked = directed.slice(0, FILMS_DIRECTOR_CHECKED);
      const details = await Promise.all(checked.map((film) => cachedFilmFacts(film.tmdbId).catch(() => null)));
      const features = directorFeatures(programme.director.id, directed, details);
      if (!features) throw new Error(`${programme.director.name} has too few features to show.`);
      const films = features.films.map((film) => ours.get(film.tmdbId) ?? listed(film));
      return { ...programme.director, films, every: features.every, from: films[0].year, to: films[films.length - 1].year };
    }),
    orLeftOut("the double bill of the day", () => billOfTheDay(programme, ours)),
    orLeftOut("the anniversary year", async () => {
      const { years, year } = programme.anniversary;
      const films = await cachedMostSeen(yearPath(year, ANNIVERSARY_MIN_VOTES));
      return { years, year, films: enough(rankedRow(films, FILMS_ROW_SIZE)).map(shown) };
    }),
    orLeftOut("the place and time", async () => {
      const { code, from, to } = programme.place;
      const films = await cachedMostSeen(placePath(code, from, to, TMDB_LISTED_MIN_VOTES));
      return { place: programme.place, films: enough(rankedRow(films, FILMS_ROW_SIZE)).map(shown) };
    }),
  ]);

  return { inCinemas, director, bill, anniversary, place };
}

/** A film as the first visitor's home page shows it: with its director, its poster's colour and TMDB's average. */
export type ShelfFilm = ListedFilm & { tmdbRating?: TmdbRating };

/**
 * What the home page for a visitor who is not signed in (#261, #335) shows of TMDB's: the day's films from the
 * list kept by hand in lib/config.ts (FIRST_VISIT_FILMS), and the double bill of the day, from the same kept
 * answer as the Films page.
 *
 * Each film is asked about once, for its title, year, director, poster and TMDB's average, and its poster is read
 * once for its colour. A film that cannot be asked about, or has no poster, is left out.
 * Null, and a null layer, mean what they mean in getFilmLayers.
 */
export async function getFirstVisitLayers(moment: Date): Promise<{ films: ShelfFilm[] | null; bill: BillLayer | null } | null> {
  if (tmdbToken() === "") return null;

  const programme = programmeFor(moment);
  const ours = await ourFilmsByTmdbId();

  const [films, bill] = await Promise.all([
    orLeftOut("the first visitor's films", async () => {
      const found = await Promise.all(
        shelfOfDay(FIRST_VISIT_FILMS, utcDay(moment)).map(async (tmdbId): Promise<ShelfFilm | null> => {
          const facts = await cachedFilmFacts(tmdbId).catch(() => null);
          if (!facts?.posterPath) return null;
          const accent = await cachedPosterAccent(facts.posterPath);
          const known = ours.get(tmdbId) ?? listed(facts);
          return { ...known, director: known.director || facts.director, accent: accent ?? known.accent, ...(facts.rating && { tmdbRating: facts.rating }) };
        }),
      );
      const shown = found.filter((film) => film !== null);
      if (shown.length < FIRST_VISIT_MIN_FILMS) throw new Error(`Only ${shown.length} films, and the carousel needs ${FIRST_VISIT_MIN_FILMS}.`);
      return shown;
    }),
    orLeftOut("the double bill of the day", () => billOfTheDay(programme, ours)),
  ]);

  return { films, bill };
}

/**
 * The films of a list kept by hand that a day shows: the next HOME_CAROUSEL_SIZE along from where the day before
 * stopped, going round the list. The same for everyone on the same day, and a list no longer than that is shown whole.
 * A person's own home page turns its rows over the same way, a row of `size` at a time (lib/home/personal.ts).
 */
export function shelfOfDay<Item = number>(shelf: readonly Item[], day: number, size: number = HOME_CAROUSEL_SIZE): Item[] {
  if (shelf.length <= size) return [...shelf];
  const start = (day * size) % shelf.length;
  return Array.from({ length: size }, (_, place) => shelf[(start + place) % shelf.length]);
}

/** Everything showing in cinemas on the day a moment falls on, best known first, or `ok: false` when TMDB could not be asked. */
export async function getEverythingShowing(moment: Date): Promise<{ ok: true; films: ListedFilm[] } | { ok: false }> {
  if (tmdbToken() === "") return { ok: false };
  try {
    const first = await cachedNowPlaying(FILMS_IN_CINEMAS_REGION, 1);
    const pagesAfter = Math.min(first.pages, FILMS_IN_CINEMAS_MAX_PAGES) - 1;
    const rest = await Promise.all(
      Array.from({ length: Math.max(pagesAfter, 0) }, (_, index) => cachedNowPlaying(FILMS_IN_CINEMAS_REGION, index + 2)),
    );
    const ours = await ourFilmsByTmdbId();
    const all = [first, ...rest].flatMap((page) => page.films);
    const once = [...new Map(all.map((film) => [film.tmdbId, film])).values()];
    return { ok: true, films: showingOn(programmeFor(moment).date, once).map((film) => ours.get(film.tmdbId) ?? fromTmdb(film)) };
  } catch (error) {
    console.warn("Could not load what is in cinemas from TMDB.", error);
    return { ok: false };
  }
}

/** The films of TMDB's "now playing" list that are showing on a day, a year-month-day date, in the list's order. */
export function showingOn(today: string, films: TmdbDatedFilm[]): TmdbDatedFilm[] {
  return films.filter((film) => isShowingNow(film.released, today));
}

/**
 * The features of one director among the films they directed, or null when there are too few to show.
 *
 * `directed` is every film they directed, best known first, and `details` is what TMDB says about the first
 * FILMS_DIRECTOR_CHECKED of them, in the same order, with null for a film that could not be read. A feature is long enough
 * and has few enough directors (see lib/config.ts). The answer is at most FILMS_DIRECTOR_SHOWN of them, the best
 * known, oldest first. `every` is true only when no film went unchecked and no feature was left out.
 */
export function directorFeatures(
  personId: number,
  directed: TmdbDatedFilm[],
  details: (TmdbFilm | null)[],
): { films: TmdbFilm[]; every: boolean } | null {
  const features = featuresAmong(personId, details);
  if (features.length < FILMS_DIRECTOR_MIN_FEATURES) return null;

  const allChecked = directed.length <= FILMS_DIRECTOR_CHECKED && details.every((film) => film !== null);
  const films = features.slice(0, FILMS_DIRECTOR_SHOWN).sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  return { films, every: allChecked && features.length <= FILMS_DIRECTOR_SHOWN };
}

/**
 * The features one person directed among films TMDB described in full, in the order given. A feature is long
 * enough, has few enough directors (see lib/config.ts) and is not marked adult. A film that could not be read is null.
 */
export function featuresAmong(personId: number, details: (TmdbFilm | null)[]): TmdbFilm[] {
  return details.filter((film): film is TmdbFilm => {
    if (!film || film.adult || film.runtime < FEATURE_MIN_MINUTES) return false;
    return film.directors.length <= FEATURE_MAX_DIRECTORS && film.directors.some((director) => director.id === personId);
  });
}

/** A row, or an error when it has too few films to be one: a thin row is left out, never filled. */
function enough<Film>(films: Film[]): Film[] {
  if (films.length < FILMS_ROW_SIZE) throw new Error(`Only ${films.length} films, and a row needs ${FILMS_ROW_SIZE}.`);
  return films.slice(0, FILMS_ROW_SIZE);
}

/** One layer, or null when it could not be made. The reason goes to the log, and the page goes on without it. */
async function orLeftOut<Layer>(what: string, make: () => Promise<Layer>): Promise<Layer | null> {
  try {
    return await make();
  } catch (error) {
    console.warn(`The Films page is without ${what} today.`, error);
    return null;
  }
}

/** A film TMDB described in full as a page lists it, under "tmdb-" and its TMDB id. */
export function listed(film: TmdbFilm): ListedFilm {
  return {
    id: `tmdb-${film.tmdbId}`,
    tmdbId: film.tmdbId,
    title: film.title,
    year: film.year,
    director: film.director,
    accent: DEFAULT_ACCENT,
    ...(film.posterPath && { poster: tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) }),
  };
}

/** The double bill a day's programme names, with what TMDB says of its two films. Throws when TMDB fails for either. */
async function billOfTheDay(programme: Programme, ours: Map<number, ListedFilm>): Promise<BillLayer> {
  const [first, second] = await Promise.all(programme.bill.films.map((film) => cachedFilmFacts(film.id)));
  const films: [BillFilm, BillFilm] = [billFilm(first, ours), billFilm(second, ours)];
  const known = first.runtime > 0 && second.runtime > 0;
  return { line: programme.bill.line, films, minutes: known ? first.runtime + second.runtime : 0 };
}

function billFilm(film: TmdbFilm, ours: Map<number, ListedFilm>): BillFilm {
  // TMDB's director and runtime either way: the bill names both, and a development film may not have them.
  return { ...(ours.get(film.tmdbId) ?? listed(film)), director: film.director, runtime: film.runtime };
}

/**
 * One page of what is showing in cinemas in one country. Throws when TMDB fails, and a failure is not kept.
 * The page is as TMDB gave it: which films count as showing today is worked out on each view (showingOn).
 */
async function cachedNowPlaying(region: string, page: number): Promise<{ films: TmdbDatedFilm[]; pages: number }> {
  "use cache";
  cacheLife(FILMS_NOW_CACHE);
  return toDatedFilmPage(await tmdbGet(nowPlayingPath(region, page), tmdbToken(), "what is in cinemas"));
}

/** The first page of a list that comes most seen first. Throws when TMDB fails. */
export async function cachedMostSeen(path: string): Promise<TmdbDatedFilm[]> {
  "use cache";
  cacheLife(FILMS_PROGRAMME_CACHE);
  return toDatedFilmPage(await tmdbGet(path, tmdbToken(), "a row of films")).films;
}

/** The films a person directed that were out by a day, best known first. Throws when TMDB fails. */
export async function cachedDirected(personId: number, today: string): Promise<TmdbDatedFilm[]> {
  "use cache";
  cacheLife(FILMS_PROGRAMME_CACHE);
  return toDirectedReleased(await tmdbGet(personFilmsPath(personId), tmdbToken(), `the films of person ${personId}`), today);
}

/** The films a person shot, as director of photography, that were out by a day, best known first. Throws when TMDB fails. */
export async function cachedShotBy(personId: number, today: string): Promise<TmdbDatedFilm[]> {
  "use cache";
  cacheLife(FILMS_PROGRAMME_CACHE);
  return toCreditedReleased(await tmdbGet(personFilmsPath(personId), tmdbToken(), `the films person ${personId} shot`), JOBS_BY_ROLE.cinematography, today);
}

/** One film with its runtime and its directors, which no list gives. Throws when TMDB fails or the film cannot be read. */
export async function cachedFilmFacts(tmdbId: number): Promise<TmdbFilm> {
  "use cache";
  cacheLife(FILMS_PROGRAMME_CACHE);
  return toTmdbFilm(await tmdbGet(`/movie/${tmdbId}?append_to_response=credits`, tmdbToken(), `film ${tmdbId}`));
}

/** The colour of a poster, or null when it could not be read. A colour is kept for days, and a failure only for minutes. */
async function cachedPosterAccent(posterPath: string): Promise<string | null> {
  "use cache";
  const accent = await posterAccent(posterPath);
  if (accent) cacheLife(FILMS_PROGRAMME_CACHE);
  else cacheLife("minutes");
  return accent;
}

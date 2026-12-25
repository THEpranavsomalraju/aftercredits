import "server-only";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import {
  SEEN_CANON,
  SEEN_DECADES,
  SEEN_FESTIVALS,
  SEEN_LIST_PAGES,
  SEEN_MIN_VOTES,
  SEEN_RECENT_YEARS,
  SEEN_RELATED_FOR_NEWEST,
  SEEN_RELATED_MIN_FILMS,
  SEEN_RELATED_MIN_VOTES,
} from "@/lib/config";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { cachedDirected, cachedFilmFacts, cachedMostSeen, listed } from "@/lib/films/layers";
import { fromTmdb, ourFilmsByTmdbId } from "@/lib/films/search";
import type { ListedFilm } from "@/lib/films/types";
import { listFollowing } from "@/lib/people/follows";
import { tmdbToken } from "@/lib/tmdb/client";
import { mostSeenPath, rankedRow, yearPath, type TmdbDatedFilm } from "@/lib/tmdb/lists";
import { readLoggedSoFar, savedFilmsByTmdbId, type LoggedSoFar } from "./seen-saved";
import { decadeHeading, layOutRows, relatedRow, type RowToFill, type SeenRow } from "./seen-rows";
import { whichHome, type WhichHome } from "./which";

// Who is opening the home page, and the films "Seen any of these?" (#336) shows them. Server only.
//
// WHERE THE FILMS COME FROM. Every film is one of TMDB's, by its TMDB id, and TMDB's lists leave adult films out
// (lib/tmdb/lists.ts). Nothing here is a score, a review or a person.
// - "Widely seen", "Since <year>" and the decades: TMDB's most seen films, of all time or of those years. A span
//   of years puts the best rated of its most seen films first. No number is ever shown.
// - "From the festivals" and "The usual canon": the ids kept by hand in lib/config.ts. A film our database
//   already has is read from it, and the rest are asked of TMDB, one question each.
// - "More by <director>" and "Also from <year>": the films that go with one the person rated.
// "use cache" keeps every answer from TMDB (lib/films/layers.ts), so a page whose rows were all drawn before asks
// it nothing.
//
// On a copy of the site with no TMDB token the rows kept by hand show the films the database has, and no others.
// A laptop with neither a token nor a database shows the demo's made-up films under a heading that says so. The
// live site never does.

/** Whoever opened the page, as far as the home page needs to know them. */
export type ReaderAtHome = {
  which: WhichHome;
  /** What they have logged. Nothing where the browser keeps the log: the browser takes those films out itself. */
  logged: LoggedSoFar;
  /** How many people they follow. */
  following: number;
  /** The id the sign-in gave. Null when nobody is signed in, and on a copy with no database. */
  userId: string | null;
};

const NOTHING_LOGGED: LoggedSoFar = { keys: new Set(), films: 0, newest: [] };

/**
 * Who is asking, and which home page is theirs (whichHome in lib/home/which.ts).
 *
 * When the database does not answer, they are taken to follow nobody and to have logged nothing, so the page of
 * films still shows. Nothing they could not otherwise see is shown by that.
 */
export async function getHomeReader(): Promise<ReaderAtHome> {
  const liveSite = isLiveSite();
  if (!databaseConfigured()) return { which: whichHome({ database: false, liveSite, following: 0, films: 0 }), logged: NOTHING_LOGGED, following: 0, userId: null };

  // Next.js can draw a page before anybody opens it. It never goes past this line then, so who is reading is only
  // ever asked for a person who opened the page.
  await connection();
  try {
    const user = await requireUser();
    // proxy.ts hands a visitor who is not signed in another page, so this is a session that ended a moment ago.
    if (user instanceof Response) return { which: { page: "ordinary" }, logged: NOTHING_LOGGED, following: 0, userId: null };
    const [following, logged] = await Promise.all([listFollowing(user.id), readLoggedSoFar(user.id)]);
    return { which: whichHome({ database: true, liveSite, following: following.length, films: logged.films }), logged, following: following.length, userId: user.id };
  } catch (error) {
    logDatabaseFailure(error);
    return { which: whichHome({ database: true, liveSite, following: 0, films: 0 }), logged: NOTHING_LOGGED, following: 0, userId: null };
  }
}

/** The rows. On a laptop with no TMDB token and no database they are one row of the demo's films, headed "Made-up films". */
export type SeenRows = { rows: SeenRow[] };

/** The rows for one person on the day a moment falls on, without the films they have logged. */
export async function getSeenRows(moment: Date, logged: LoggedSoFar): Promise<SeenRows> {
  if (tmdbToken() === "" && !databaseConfigured()) {
    if (isLiveSite()) return { rows: [] };
    const films = (await getDevFilms()).map(({ id, title, year, director, accent, poster, tmdbId }) => ({ id, title, year, director, accent, poster, tmdbId }));
    return { rows: layOutRows([{ id: "made-up", heading: "Made-up films", films }], logged.keys) };
  }

  const today = moment.toISOString().slice(0, 10);
  const year = moment.getUTCFullYear();
  const ours = await ourFilmsByTmdbId();
  const shown = (film: TmdbDatedFilm) => ours.get(film.tmdbId) ?? fromTmdb(film);
  /**
   * The most seen films that are out and have a poster. With no years they are the most seen there are, the most
   * seen first. For a span of years they are that span's most seen with the best rated of them first (rankedRow),
   * as the Films page orders a year: by votes alone, a decade is its sequels.
   */
  const mostSeen = async (years?: { from: number; to: number }): Promise<ListedFilm[]> => {
    if (tmdbToken() === "") return [];
    const pages = await Promise.all(Array.from({ length: SEEN_LIST_PAGES }, (_, index) => cachedMostSeen(mostSeenPath(SEEN_MIN_VOTES, index + 1, years))));
    const out = pages.flat().filter(isOutWithPoster(today));
    return (years ? rankedRow(out, out.length) : out).map(shown);
  };

  const sources = await Promise.all([
    ...logged.newest.slice(0, SEEN_RELATED_FOR_NEWEST).map((tmdbId) => orLeftOut(`the row for film ${tmdbId}`, () => relatedTo(tmdbId, moment))),
    orLeftOut("the most seen films", async () => ({ id: "widely-seen", heading: "Widely seen", films: await mostSeen() })),
    orLeftOut("the last few years", async () => ({
      id: "recent",
      heading: `Since ${year - SEEN_RECENT_YEARS}`,
      films: await mostSeen({ from: year - SEEN_RECENT_YEARS, to: year }),
    })),
    orLeftOut("the festival films", async () => ({ id: "festivals", heading: "From the festivals", note: "since 2018", films: await keptByHand(SEEN_FESTIVALS, ours) })),
    ...SEEN_DECADES.slice(0, 2).map((first) => decadeRow(first, mostSeen)),
    orLeftOut("the canon", async () => ({ id: "canon", heading: "The usual canon", films: await keptByHand(SEEN_CANON, ours) })),
    ...SEEN_DECADES.slice(2).map((first) => decadeRow(first, mostSeen)),
  ]);

  return { rows: layOutRows(sources.flatMap((row) => row ?? []), logged.keys) };
}

function decadeRow(firstYear: number, mostSeen: (years: { from: number; to: number }) => Promise<ListedFilm[]>): Promise<RowToFill | null> {
  return orLeftOut(`the ${firstYear}s`, async () => ({
    id: `decade-${firstYear}`,
    heading: decadeHeading(firstYear),
    films: await mostSeen({ from: firstYear, to: firstYear + 9 }),
  }));
}

/** True for a film that has come out by `today`, a year-month-day date, and has a poster to know it by. */
function isOutWithPoster(today: string) {
  return (film: TmdbDatedFilm) => film.posterPath !== null && film.released <= today;
}

/** How many films TMDB is asked about at the same moment, for a row kept by hand. */
const ASKED_AT_ONCE = 12;

/**
 * The films of a list kept by hand, in the list's order. A film our database has comes from it. The others are
 * asked of TMDB, a few at a time, and one TMDB does not have, cannot be reached for, marks as adult or has no
 * poster for is left out.
 */
export async function keptByHand(tmdbIds: readonly number[], ours: Map<number, ListedFilm>): Promise<ListedFilm[]> {
  const saved = databaseConfigured() ? await savedFilmsByTmdbId(tmdbIds).catch((error) => (logDatabaseFailure(error), new Map<number, ListedFilm>())) : new Map<number, ListedFilm>();
  const found = new Map<number, ListedFilm>();
  for (const tmdbId of tmdbIds) {
    const known = ours.get(tmdbId) ?? saved.get(tmdbId);
    if (known) found.set(tmdbId, known);
  }

  const toAsk = tmdbToken() === "" ? [] : tmdbIds.filter((tmdbId) => !found.has(tmdbId));
  for (let start = 0; start < toAsk.length; start += ASKED_AT_ONCE) {
    const asked = await Promise.all(toAsk.slice(start, start + ASKED_AT_ONCE).map((tmdbId) => cachedFilmFacts(tmdbId).catch(() => null)));
    for (const film of asked) {
      if (film && !film.adult && film.posterPath !== null) found.set(film.tmdbId, listed(film));
    }
  }
  return tmdbIds.flatMap((tmdbId) => found.get(tmdbId) ?? []);
}

/**
 * The row that goes with one film a person rated (relatedRow in lib/home/seen-rows.ts), or null when there is
 * none: no TMDB token, a film TMDB does not have, or too few films either way. Throws when TMDB fails.
 *
 * One question to TMDB for the film, one for its director's films, and one for its year only when the director
 * has too few.
 */
export async function relatedTo(tmdbId: number, moment: Date): Promise<RowToFill | null> {
  if (tmdbToken() === "") return null;
  const today = moment.toISOString().slice(0, 10);
  const ours = await ourFilmsByTmdbId();
  const shown = (film: TmdbDatedFilm) => ours.get(film.tmdbId) ?? fromTmdb(film);
  const known = (film: TmdbDatedFilm) => film.posterPath !== null && film.votes >= SEEN_RELATED_MIN_VOTES;

  const film = await cachedFilmFacts(tmdbId);
  const rated = { id: `tmdb-${film.tmdbId}`, tmdbId: film.tmdbId, year: film.year };
  const director = film.directors.length === 1 ? film.directors[0] : null;
  const directed = director ? (await cachedDirected(director.id, today)).filter(known).map(shown) : [];

  const byDirector = relatedRow({ film: rated, director, directed, sameYear: [] });
  if (byDirector) return byDirector;
  // Counted before the year is asked for, so a director with enough films costs one question less.
  const sameYear = (await cachedMostSeen(yearPath(film.year, SEEN_MIN_VOTES))).filter(isOutWithPoster(today)).map(shown);
  return sameYear.length >= SEEN_RELATED_MIN_FILMS ? relatedRow({ film: rated, director: null, directed: [], sameYear }) : null;
}

/** One row's films, or null when they could not be had. The reason goes to the log, and the page goes on without the row. */
async function orLeftOut(what: string, make: () => Promise<RowToFill | null>): Promise<RowToFill | null> {
  try {
    return await make();
  } catch (error) {
    console.warn(`“Seen any of these?” is without ${what}.`, error);
    return null;
  }
}

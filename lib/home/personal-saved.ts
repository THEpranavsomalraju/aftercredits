import "server-only";
import { and, arrayOverlaps, between, eq, gte, inArray, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import { HOME_CAROUSEL_SIZE, HOME_MOST_WATCHED_DAYS, PERSONAL_COUNTRY_DEFAULT, PERSONAL_FEATURE_MIN_MINUTES } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { filmGenres, films, logs, peopleCredits } from "@/lib/db/schema";
import type { CrewMember } from "@/lib/films/crew";
import type { ListedFilm } from "@/lib/films/types";
import { filmKeyOf } from "@/lib/logs/mine";
import { countedRating, DIRECTORS } from "@/lib/logs/saved";
import { LOG_IS_SHOWN } from "@/lib/people/profile";
import { ANIMATION_GENRE } from "@/lib/tmdb/lists";
import type { LoggedFilm, WatchedByPeople } from "./personal";
import { LISTED_COLUMNS, listedFromRow } from "./seen-saved";

// What a person's own home page (#345) reads from the database. These throw when it cannot be reached.
//
// WHOSE LOG IS READ. readMyLog takes a person's id, and it is the id the sign-in gave, never one the browser
// sent. It reads every log of theirs, "only me" too: the page it shapes is drawn for that person alone, and
// nothing in it is kept in a cache or sent to anyone else. NOTHING HERE MAY EVER TAKE ANOTHER PERSON'S ID.
//
// Everything else here is about films, which are TMDB's and public, or is a count over everyone's logs that
// leaves out the ones kept "only me" (mostWatchedFilms).

/** The two jobs a layer is drawn from, as the credits table names them (CREW_ROLES in lib/films/crew.ts). */
type CreditedRole = "director" | "cinematography";

/**
 * A person's whole log as their home page reads it: each film once, with the one rating they have of it and
 * who directed and shot it, the countries that made it, and whether it is animated. Nothing they wrote is read,
 * and no date. Three reads, however long the log.
 */
export async function readMyLog(userId: string): Promise<LoggedFilm[]> {
  const database = getDatabase();
  const mine = database.select({ filmId: logs.filmId }).from(logs).where(eq(logs.userId, userId));
  const [rows, credits, animated] = await Promise.all([
    database
      .select({
        id: logs.id,
        rating: logs.rating,
        didNotFinish: logs.didNotFinish,
        importId: logs.importId,
        watchedOn: logs.watchedOn,
        createdAt: logs.createdAt,
        filmRowId: films.id,
        tmdbId: films.tmdbId,
        title: films.title,
        year: films.year,
        language: films.language,
        countries: films.countries,
      })
      .from(logs)
      .innerJoin(films, eq(films.id, logs.filmId))
      .where(eq(logs.userId, userId)),
    database
      .selectDistinct({ filmRowId: peopleCredits.filmId, role: peopleCredits.role, position: peopleCredits.position, name: peopleCredits.name, personId: peopleCredits.tmdbPersonId })
      .from(peopleCredits)
      .where(
        and(
          inArray(peopleCredits.role, ["director", "cinematography"] satisfies CreditedRole[]),
          isNotNull(peopleCredits.tmdbPersonId),
          // Only the films this person logged. Whose films they are is decided here, by the id the sign-in gave.
          inArray(peopleCredits.filmId, mine),
        ),
      )
      .orderBy(peopleCredits.filmId, peopleCredits.role, peopleCredits.position),
    // Which of their films are animated. Only the films this person logged, by the same id.
    database
      .select({ filmRowId: filmGenres.filmId })
      .from(filmGenres)
      .where(and(eq(filmGenres.genre, ANIMATION_GENRE.name), inArray(filmGenres.filmId, mine))),
  ]);
  const drawn = new Set(animated.map((row) => row.filmRowId));

  const crew = new Map<string, Record<CreditedRole, CrewMember[]>>();
  for (const credit of credits) {
    if (credit.personId === null) continue;
    const ofFilm = crew.get(credit.filmRowId) ?? { director: [], cinematography: [] };
    ofFilm[credit.role as CreditedRole].push({ id: credit.personId, name: credit.name });
    crew.set(credit.filmRowId, ofFilm);
  }

  const byFilm = new Map<string, typeof rows>();
  for (const row of rows) byFilm.set(row.filmRowId, [...(byFilm.get(row.filmRowId) ?? []), row]);

  return [...byFilm.entries()].map(([filmRowId, ofFilm]) => {
    const [film] = ofFilm;
    return {
      key: filmKeyOf({ filmId: filmRowId, tmdbId: film.tmdbId ?? undefined }),
      tmdbId: film.tmdbId,
      title: film.title,
      year: film.year,
      language: film.language ?? "",
      countries: film.countries,
      animated: drawn.has(filmRowId),
      rating: countedRating(ofFilm),
      finished: ofFilm.some((log) => !log.didNotFinish),
      directors: crew.get(filmRowId)?.director ?? [],
      shotBy: crew.get(filmRowId)?.cinematography ?? [],
    };
  });
}

/** How many films a row is drawn from when our own database stands in for TMDB. */
const SAVED_ROW_READ = 40;

/**
 * The films our database has that one person directed, or shot, by TMDB's id for the person. It stands in when
 * TMDB cannot be asked, so a layer shows what is known and no more. A film known to run under
 * PERSONAL_FEATURE_MIN_MINUTES is left out. In a fixed order: the newest film first.
 */
export async function savedFilmsCreditedTo(personId: number, role: CreditedRole): Promise<ListedFilm[]> {
  const rows = await getDatabase()
    .selectDistinct(LISTED_COLUMNS)
    .from(films)
    .innerJoin(peopleCredits, eq(peopleCredits.filmId, films.id))
    .where(
      and(
        eq(peopleCredits.tmdbPersonId, personId),
        eq(peopleCredits.role, role),
        isNotNull(films.tmdbId),
        isNotNull(films.year),
        or(isNull(films.runtime), gte(films.runtime, PERSONAL_FEATURE_MIN_MINUTES)),
      ),
    )
    .orderBy(sql`${films.year} desc`, films.tmdbId)
    .limit(SAVED_ROW_READ);
  return rows.flatMap((row) => listedFromRow(row) ?? []);
}

/** A film our database stands in with, and whether it files it under Animation, so a row can hold its share of animated films (animatedAtMost). */
export type SavedRowFilm = ListedFilm & { animated: boolean };

/** True for a film our database files under Animation. */
const IS_ANIMATED = sql<boolean>`exists (select 1 from ${filmGenres} where ${filmGenres.filmId} = ${films.id} and ${filmGenres.genre} = ${ANIMATION_GENRE.name})`;
const ROW_COLUMNS = { ...LISTED_COLUMNS, animated: IS_ANIMATED };
const rowFilm = (row: Parameters<typeof listedFromRow>[0] & { animated: boolean }): SavedRowFilm[] => {
  const film = listedFromRow(row);
  return film ? [{ ...film, animated: row.animated }] : [];
};

/** The films our database has from a run of years, for when TMDB cannot be asked. In a fixed order: by year, then by TMDB's id. */
export async function savedFilmsOfYears(from: number, to: number): Promise<SavedRowFilm[]> {
  const rows = await getDatabase()
    .select(ROW_COLUMNS)
    .from(films)
    .where(and(between(films.year, from, to), isNotNull(films.tmdbId)))
    .orderBy(films.year, films.tmdbId)
    .limit(SAVED_ROW_READ);
  return rows.flatMap(rowFilm);
}

/**
 * The films our database has that count for one country, by the name it keeps, for when TMDB cannot be asked:
 * the country is the first one listed, and PERSONAL_COUNTRY_DEFAULT had no hand in the film (countryOf in
 * lib/home/personal.ts). A film known to run under PERSONAL_FEATURE_MIN_MINUTES is left out. In a fixed order:
 * by year, then by TMDB's id.
 */
export async function savedFilmsOfCountry(name: string): Promise<SavedRowFilm[]> {
  const rows = await getDatabase()
    .select(ROW_COLUMNS)
    .from(films)
    .where(
      and(
        // Postgres counts the places of a list from one.
        sql`${films.countries}[1] = ${name}`,
        not(arrayOverlaps(films.countries, [...PERSONAL_COUNTRY_DEFAULT])),
        isNotNull(films.tmdbId),
        isNotNull(films.year),
        or(isNull(films.runtime), gte(films.runtime, PERSONAL_FEATURE_MIN_MINUTES)),
      ),
    )
    .orderBy(films.year, films.tmdbId)
    .limit(SAVED_ROW_READ);
  return rows.flatMap(rowFilm);
}

/** A film of a double bill as our database has it: with its directors as one line and its runtime in minutes (0 when not known). */
export type SavedBillFilm = ListedFilm & { runtime: number };

/** The films our database has among these TMDB ids, each with its director and its runtime, which a double bill names. */
export async function savedBillFilms(tmdbIds: readonly number[]): Promise<Map<number, SavedBillFilm>> {
  const found = new Map<number, SavedBillFilm>();
  if (tmdbIds.length === 0) return found;
  const rows = await getDatabase()
    .select({ ...LISTED_COLUMNS, runtime: films.runtime, director: DIRECTORS })
    .from(films)
    .where(inArray(films.tmdbId, [...tmdbIds]));
  for (const row of rows) {
    const film = listedFromRow(row);
    if (film?.tmdbId !== undefined) found.set(film.tmdbId, { ...film, director: row.director ?? "", runtime: Math.max(0, row.runtime ?? 0) });
  }
  return found;
}

/**
 * The films watched by the most people in the last HOME_MOST_WATCHED_DAYS days, the most people first, with
 * how many. Of two watched by as many, the one watched last, and then the lower TMDB id. At most HOME_CAROUSEL_SIZE.
 *
 * IT COUNTS PEOPLE, NEVER RATINGS: a person counts once for a film however often they logged it and whatever
 * they gave it. It goes by the day a film was watched, so a history brought in from a file is not "this week",
 * and a log with no watch day is not counted. A log kept "only me" is not counted (LOG_IS_SHOWN), and neither is
 * one of a film the person did not finish. Nobody's name is read: the answer is films and numbers.
 */
export async function mostWatchedFilms(): Promise<WatchedByPeople<ListedFilm>[]> {
  const people = sql<number>`count(distinct ${logs.userId})::int`;
  const rows = await getDatabase()
    .select({ ...LISTED_COLUMNS, director: DIRECTORS, people })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .where(
      and(
        LOG_IS_SHOWN,
        sql`not ${logs.didNotFinish}`,
        isNotNull(films.year),
        isNotNull(films.posterPath),
        sql`${logs.watchedOn} >= current_date - ${HOME_MOST_WATCHED_DAYS}::int`,
        // A day ahead of the server's own, for a person whose evening is already tomorrow there.
        sql`${logs.watchedOn} <= current_date + 1`,
      ),
    )
    .groupBy(films.id)
    .orderBy(sql`${people} desc`, sql`max(${logs.watchedOn}) desc`, films.tmdbId)
    .limit(HOME_CAROUSEL_SIZE);

  return rows.flatMap((row) => {
    const film = listedFromRow(row);
    return film ? [{ film: { ...film, director: row.director ?? "" }, people: row.people }] : [];
  });
}

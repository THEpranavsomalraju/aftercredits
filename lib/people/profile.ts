import "server-only";
import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { PERSON_LOGS_PAGE_SIZE, REVIEWS_PAGE_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, follows, logs, profiles } from "@/lib/db/schema";
import { filmIdForTmdb } from "@/lib/logs/mine";
import { DIRECTORS, REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { after, REWATCH_AS_OTHERS_SEE_IT } from "@/lib/reviews/saved";
import { writeCursor, type ReviewsCursor } from "@/lib/reviews/wire";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { personCanBeReadBy } from "./readable";
import type { PersonLogYear, PersonReview, PersonShown, PublicLog } from "./shown";

// Another person's profile, read from the database: who they are, their logs and their reviews, for a reader.
//
// Every function takes the reader's id first, the one requireUser() gave, and the person's username. EVERY
// STATEMENT HERE CARRIES thisPerson BELOW, which is personCanBeReadBy (lib/people/readable.ts) on the profile the
// username names. So a username nobody has, a person who has not chosen one, and a block in either direction
// are the same thing here: the query finds no row. Nothing is read first and filtered after.
//
// What is private never leaves the database: a log that is "only me" is left out by LOG_IS_SHOWN in the query,
// a review by REVIEW_IS_PUBLIC, and the columns are the fixed lists below.
//
// Nothing is kept in a cache, so a log made private or a block is in force from the very next request.
// They throw when the database cannot be reached. The caller decides what the person is told.

/** The profile a username names, when this reader may be shown that person. The profiles row in the query is theirs. */
function thisPerson(readerId: string, username: string): SQL | undefined {
  // A username is kept in small letters, and the unique index on it is what finds the row.
  return and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), personCanBeReadBy(readerId));
}

/**
 * THE ONE PLACE THAT DECIDES WHICH OF A PERSON'S LOGS ANYONE ELSE IS SHOWN: one that is not "only me", of a
 * film TMDB knows, so it has a page to open. Whether its words can be read is REVIEW_IS_PUBLIC's to say.
 */
export const LOG_IS_SHOWN = sql<boolean>`(not ${logs.onlyMe} and ${films.tmdbId} is not null)`;

/** How many films the person has logged where others can see. A film logged more than once counts once. */
const FILMS_LOGGED = sql<number>`(
  select count(distinct shown.film_id)::int
  from ${logs} as shown join ${films} as shown_film on shown_film.id = shown.film_id
  where shown.user_id = ${profiles.id} and not shown.only_me and shown_film.tmdb_id is not null
)`;

export type PersonFound = {
  /** True when the username is the reader's own. */
  yours: boolean;
  /** True when the reader follows them. Only the reader is ever told this. */
  following: boolean;
  person: PersonShown;
};

/**
 * THE ONE FUNCTION THAT READS A PERSON FOR SOMEONE ELSE. Who has this username, as this reader may be shown
 * them, or null: for a username nobody has, for text that could never be one, and for a person a block stands
 * between, in either direction. A person who has not chosen a username cannot be named at all. Nothing tells
 * these apart.
 *
 * How many films they logged is worked out only when they left "Show my counts" on. Otherwise the number is
 * never read.
 */
export async function personFor(readerId: string, username: string): Promise<PersonFound | null> {
  const [row] = await getDatabase()
    .select({
      // Read only to say whether this is the reader. It is never part of the answer.
      id: profiles.id,
      username: profiles.username,
      displayName: profiles.displayName,
      picture: PICTURE_OF_PERSON,
      pronouns: profiles.pronouns,
      about: profiles.about,
      link: profiles.link,
      filmsLogged: sql<number | null>`case when ${profiles.showCounts} then ${FILMS_LOGGED} end`,
      following: sql<boolean>`exists (
        select 1 from ${follows} where ${follows.followerId} = ${readerId} and ${follows.followeeId} = ${profiles.id}
      )`,
    })
    .from(profiles)
    .where(thisPerson(readerId, username));
  if (!row || row.username === null) return null;

  return {
    yours: row.id === readerId,
    following: row.following,
    person: {
      username: row.username,
      displayName: row.displayName ?? displayNameFrom(row.username),
      ...(row.picture && { picture: row.picture }),
      pronouns: row.pronouns || null,
      about: row.about || null,
      link: row.link || null,
      filmsLogged: row.filmsLogged,
    },
  };
}

/** The little of a film that a row or a poster draws. */
export const FILM_SHOWN_COLUMNS = {
  tmdbId: films.tmdbId,
  title: films.title,
  filmYear: films.year,
  posterPath: films.posterPath,
  accentHex: films.accentHex,
};

type FilmShownRow = { tmdbId: number | null; title: string; filmYear: number | null; posterPath: string | null; accentHex: string | null; director?: string | null };

export function toShownFilm(row: FilmShownRow): PublicLog["film"] {
  return {
    // LOG_IS_SHOWN leaves out a film with no TMDB id, so there is always one.
    filmId: filmIdForTmdb(row.tmdbId ?? 0),
    title: row.title,
    ...(row.filmYear !== null && { year: row.filmYear }),
    ...(row.director && { director: row.director }),
    ...(row.posterPath && { poster: tmdbImageUrl(row.posterPath, TMDB_POSTER_SIZE) }),
    ...(row.accentHex && { accent: row.accentHex }),
  };
}

// To the millionth of a second, which is how exactly the database keeps it: the next page starts after this very moment.
const MADE_AT = sql<string>`to_char(${logs.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Newest watch day first, then the newest made. Logs with no watch day come last. The order `after` pages by. */
export const NEWEST_FIRST = [sql`${logs.watchedOn} desc nulls last`, sql`${logs.createdAt} desc`, sql`${logs.id} desc`];

/**
 * THE ONLY COLUMNS OF A LOG THAT A PERSON'S PROFILE GIVES ANYONE ELSE. No review words (those are
 * PERSON_REVIEW_COLUMNS), and no watched_with, tags, place, details_line, how_watched, cut, version_note,
 * import_id, only_me or review_private. A column that is not here cannot leak.
 */
export const PUBLIC_LOG_COLUMNS = {
  id: logs.id,
  ...FILM_SHOWN_COLUMNS,
  director: DIRECTORS,
  watchedOn: logs.watchedOn,
  rating: logs.rating,
  didNotFinish: logs.didNotFinish,
  rewatch: REWATCH_AS_OTHERS_SEE_IT,
  // Whether there are words the reader may read, and never whether there are words they may not.
  reviewed: REVIEW_IS_PUBLIC,
  madeAt: MADE_AT,
};

type PublicLogRow = FilmShownRow & {
  id: string;
  watchedOn: string | null;
  rating: string | null;
  didNotFinish: boolean;
  rewatch: boolean;
  reviewed: boolean;
};

/** A row of PUBLIC_LOG_COLUMNS as the log someone else is shown. The one function that builds it, here and for "Lately" (lib/people/lately.ts). */
export function toPublicLog(row: PublicLogRow): PublicLog {
  return {
    id: row.id,
    film: toShownFilm(row),
    ...(row.watchedOn !== null && { watchedOn: row.watchedOn }),
    // The numeric column comes back as text.
    ...(row.rating !== null && { rating: Number(row.rating) }),
    didNotFinish: row.didNotFinish,
    rewatch: row.rewatch,
    reviewed: row.reviewed,
  };
}

export type PublicLogsPage = { logs: PublicLog[]; next: string | null };

type LogsAsked = {
  /** Only the films watched in this year. */
  year?: number;
  /** Where the page before ended. */
  after?: ReviewsCursor;
  /** How many logs at most. A page (PERSON_LOGS_PAGE_SIZE) when left out, and never more than one. */
  atMost?: number;
};

/**
 * One page of a person's logs as this reader may be shown them: the newest watch day first, PERSON_LOGS_PAGE_SIZE
 * at a time. Null when the reader may not be shown that person at all (see personFor). A person whose logs are
 * all "only me" gives no logs, exactly as a person who logged nothing.
 *
 * Only what others are shown is here, also when a person asks for their own.
 */
export async function publicLogsOf(readerId: string, username: string, asked: LogsAsked = {}): Promise<PublicLogsPage | null> {
  const database = getDatabase();
  const [person] = await database.select({ username: profiles.username }).from(profiles).where(thisPerson(readerId, username));
  if (!person) return null;

  const size = Math.min(asked.atMost ?? PERSON_LOGS_PAGE_SIZE, PERSON_LOGS_PAGE_SIZE);
  const inYear =
    asked.year === undefined ? undefined : sql`(${logs.watchedOn} >= make_date(${asked.year}::int, 1, 1) and ${logs.watchedOn} < make_date(${asked.year}::int + 1, 1, 1))`;
  // The rule is asked again with the logs, so a block made between the two reads gives none of them.
  const rows = await database
    .select(PUBLIC_LOG_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPerson(readerId, username), LOG_IS_SHOWN, inYear, asked.after && after(asked.after)))
    .orderBy(...NEWEST_FIRST)
    // One more than a page holds. It says whether there is a next page, and is not given out.
    .limit(size + 1);

  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  return {
    logs: page.map(toPublicLog),
    next: rows.length > page.length ? writeCursor({ watchedOn: last.watchedOn, madeAt: last.madeAt, id: last.id }) : null,
  };
}

/**
 * The years a person watched films in, newest first, each with how many films, as this reader may be shown
 * them. Only logs others are shown count. The counts are null when the person turned "Show my counts" off: the
 * years still lead into their log. Null when the reader may not be shown that person at all.
 */
export async function logYearsOf(readerId: string, username: string): Promise<PersonLogYear[] | null> {
  const database = getDatabase();
  const [person] = await database.select({ username: profiles.username }).from(profiles).where(thisPerson(readerId, username));
  if (!person) return null;

  const year = sql<number>`extract(year from ${logs.watchedOn})::int`;
  return database
    .select({ year, films: sql<number | null>`case when ${profiles.showCounts} then count(distinct ${logs.filmId})::int end` })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPerson(readerId, username), LOG_IS_SHOWN, isNotNull(logs.watchedOn)))
    .groupBy(year, profiles.showCounts)
    .orderBy(sql`${year} desc`);
}

/**
 * THE ONLY COLUMNS OF A REVIEW THAT A PERSON'S PROFILE GIVES ANYONE ELSE. No watched_with, tags, place,
 * details_line, import_id, only_me or review_private.
 */
export const PERSON_REVIEW_COLUMNS = {
  id: logs.id,
  ...FILM_SHOWN_COLUMNS,
  rating: logs.rating,
  review: logs.review,
  spoilers: logs.spoilers,
  watchedOn: logs.watchedOn,
  rewatch: REWATCH_AS_OTHERS_SEE_IT,
  didNotFinish: logs.didNotFinish,
  madeAt: MADE_AT,
};

type PersonReviewRow = FilmShownRow & {
  id: string;
  rating: string | null;
  review: string;
  spoilers: boolean;
  watchedOn: string | null;
  rewatch: boolean;
  didNotFinish: boolean;
};

/** A row of PERSON_REVIEW_COLUMNS as the review someone else is shown. The one function that builds it, here and for a visitor (lib/people/public.ts). */
export function toPersonReview(row: PersonReviewRow): PersonReview {
  return {
    id: row.id,
    film: toShownFilm(row),
    // The numeric column comes back as text.
    ...(row.rating !== null && { rating: Number(row.rating) }),
    text: row.review,
    spoilers: row.spoilers,
    ...(row.watchedOn !== null && { watchedOn: row.watchedOn }),
    rewatch: row.rewatch,
    didNotFinish: row.didNotFinish,
  };
}

export type PersonReviewsPage = { reviews: PersonReview[]; next: string | null };

/**
 * One page of the reviews a person has published, as this reader may read them: the newest watch day first,
 * REVIEWS_PAGE_SIZE at a time, or `atMost` when that is fewer. A review kept private, one on a log that is "only
 * me", and one an admin took down are never found (REVIEW_IS_PUBLIC). Null when the reader may not be shown that
 * person at all.
 */
export async function publicReviewsBy(
  readerId: string,
  username: string,
  asked: { after?: ReviewsCursor; atMost?: number } = {},
): Promise<PersonReviewsPage | null> {
  const database = getDatabase();
  const [person] = await database.select({ username: profiles.username }).from(profiles).where(thisPerson(readerId, username));
  if (!person) return null;

  const size = Math.min(asked.atMost ?? REVIEWS_PAGE_SIZE, REVIEWS_PAGE_SIZE);
  const rows = await database
    .select(PERSON_REVIEW_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPerson(readerId, username), LOG_IS_SHOWN, REVIEW_IS_PUBLIC, asked.after && after(asked.after)))
    .orderBy(...NEWEST_FIRST)
    .limit(size + 1);

  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  return {
    reviews: page.map(toPersonReview),
    next: rows.length > page.length ? writeCursor({ watchedOn: last.watchedOn, madeAt: last.madeAt, id: last.id }) : null,
  };
}

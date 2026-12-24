import "server-only";
import { and, eq, inArray, isNotNull, not, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  SHARED_DISAGREE_MIN_STARS,
  SHARED_DISAGREE_SHOWN,
  SHARED_LOVED_MIN_RATING,
  SHARED_PAGE_SIZE,
  SHARED_SHELF_FILMS,
} from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, logs, profiles } from "@/lib/db/schema";
import { COUNTED_RATING_FIRST, REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { FILM_SHOWN_COLUMNS, LOG_IS_SHOWN, NEWEST_FIRST, toShownFilm } from "./profile";
import { personCanBeReadBy } from "./readable";
import type { LovedFilm, SharedAnswer, SharedFilm, SharedPageAnswer } from "./shown";

// "You and them": what a reader and one other person both rated, for the other person's profile.
//
// IT IS ONLY EVER WORKED OUT BETWEEN THE READER AND THE PERSON NAMED. Every function takes the reader's id first,
// the one requireUser() gave, and one username. There is no way to ask it about two other people.
//
// WHAT COUNTS, FOR BOTH PEOPLE ALIKE: a rated, finished viewing whose log is not "only me", of a film TMDB knows
// (LOG_IS_SHOWN in lib/people/profile.ts). A person's rating of a film is the one countedRatings would take
// (lib/logs/saved.ts), among those logs only. So a private log is never read here, the reader's own included:
// what the reader is shown is exactly what the other person would be shown from their side.
//
// The one place the reader's private logs are looked at is "new to you": a film the reader logged in any way is
// not new to them. That only ever takes a film out of what the reader themself is shown.
//
// The person is found with personCanBeReadBy in every statement, so a username nobody has, a person with no
// username and a block in either direction all read as nobody, and a block made between two statements gives
// nothing. Nothing is stored and nothing is kept in a cache. The only columns that leave are the film's
// (FILM_SHOWN_COLUMNS), the two ratings and the id of a review the reader may read: never watched_with, tags,
// place or the details line.
//
// WHAT IT COSTS: each statement reads every rated log of both people once, through the index on
// (user_id, film_id), and joins the two by film. A summary is five statements and a page is three. That is why
// the route has a limit of its own ("people-shared"). Storing the pairs would end it (#51, docs/LATER.md).
// These throw when the database cannot be reached.

/** The profile a username names, when this reader may be shown that person. */
function thisPerson(readerId: string, username: string): SQL | undefined {
  return and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), personCanBeReadBy(readerId));
}

/** A rated, finished viewing that others are shown. */
const RATING_IS_SHOWN = and(LOG_IS_SHOWN, isNotNull(logs.rating), not(logs.didNotFinish));

/** The two people's ratings, one row a film each: `mine` is the reader's, `theirs` the person's. */
function bothRatings(readerId: string, username: string) {
  const database = getDatabase();
  const rated = { filmId: logs.filmId, rating: logs.rating, watchedOn: logs.watchedOn };
  const mine = database.$with("mine").as(
    database
      .selectDistinctOn([logs.filmId], rated)
      .from(logs)
      .innerJoin(films, eq(films.id, logs.filmId))
      .where(and(eq(logs.userId, readerId), RATING_IS_SHOWN))
      .orderBy(logs.filmId, ...COUNTED_RATING_FIRST),
  );
  const theirs = database.$with("theirs").as(
    database
      .selectDistinctOn([logs.filmId], rated)
      .from(logs)
      .innerJoin(films, eq(films.id, logs.filmId))
      .innerJoin(profiles, eq(profiles.id, logs.userId))
      .where(and(thisPerson(readerId, username), RATING_IS_SHOWN))
      .orderBy(logs.filmId, ...COUNTED_RATING_FIRST),
  );
  return { database, mine, theirs };
}

type SharedRow = Parameters<typeof toShownFilm>[0] & { filmRowId: string; yours?: string | null; theirs: string | null };

/** The film of a row as a shelf draws it. LOG_IS_SHOWN leaves out a film with no TMDB id, so there is always one. */
function filmOf(row: SharedRow): SharedFilm["film"] {
  return { ...toShownFilm(row), tmdbId: row.tmdbId ?? 0 };
}

/**
 * The person's newest review of each of these films that the reader may read (REVIEW_IS_PUBLIC), by the film's
 * row. A film with none is not in it.
 */
async function reviewsOf(readerId: string, username: string, filmRowIds: string[]): Promise<Map<string, string>> {
  if (filmRowIds.length === 0) return new Map();
  const rows = await getDatabase()
    .selectDistinctOn([logs.filmId], { filmId: logs.filmId, id: logs.id })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPerson(readerId, username), LOG_IS_SHOWN, REVIEW_IS_PUBLIC, inArray(logs.filmId, filmRowIds)))
    .orderBy(logs.filmId, ...NEWEST_FIRST);
  return new Map(rows.map((row) => [row.filmId, row.id]));
}

function toSharedFilms(rows: SharedRow[], reviews: Map<string, string>): SharedFilm[] {
  return rows.map((row) => {
    const reviewId = reviews.get(row.filmRowId);
    // The numeric column comes back as text.
    return { film: filmOf(row), yours: Number(row.yours), theirs: Number(row.theirs), ...(reviewId && { reviewId }) };
  });
}

/**
 * What the reader and this person have in common, for the top of the person's profile: how many films both
 * rated, the first SHARED_SHELF_FILMS both loved, the first SHARED_SHELF_FILMS the person loved that the reader
 * has not logged, and the SHARED_DISAGREE_SHOWN they are furthest apart on.
 *
 * Null when the reader may not be shown that person at all (see personFor). When either of the two has rated
 * nothing that counts, everything is empty, "new to you" too: there is nothing to set side by side. Asking about
 * yourself gives null as well, so nobody is compared with themself.
 */
export async function sharedWith(readerId: string, username: string): Promise<SharedAnswer | null> {
  const { database, mine, theirs } = bothRatings(readerId, username);
  const [person] = await database.select({ id: profiles.id }).from(profiles).where(thisPerson(readerId, username));
  if (!person || person.id === readerId) return null;

  const loved = sql`${mine.rating} >= ${SHARED_LOVED_MIN_RATING} and ${theirs.rating} >= ${SHARED_LOVED_MIN_RATING}`;
  const apart = sql`abs(${mine.rating} - ${theirs.rating})`;
  const columns = { filmRowId: films.id, ...FILM_SHOWN_COLUMNS, yours: mine.rating, theirs: theirs.rating };
  const both = () =>
    database.with(mine, theirs).select(columns).from(mine).innerJoin(theirs, eq(theirs.filmId, mine.filmId)).innerJoin(films, eq(films.id, mine.filmId));
  const anyLogOfMine = alias(logs, "any_log_of_mine");

  const [[counts], bothLoved, disagree, newToYou] = await Promise.all([
    database
      .with(mine, theirs)
      .select({
        total: sql<number>`count(*)::int`,
        bothLoved: sql<number>`(count(*) filter (where ${loved}))::int`,
        disagree: sql<number>`(count(*) filter (where ${apart} >= ${SHARED_DISAGREE_MIN_STARS}))::int`,
      })
      .from(mine)
      .innerJoin(theirs, eq(theirs.filmId, mine.filmId)),
    both()
      .where(loved)
      .orderBy(sql`${mine.rating} + ${theirs.rating} desc`, films.title, films.id)
      .limit(SHARED_SHELF_FILMS),
    both()
      .where(sql`${apart} >= ${SHARED_DISAGREE_MIN_STARS}`)
      .orderBy(sql`${apart} desc`, films.title, films.id)
      .limit(SHARED_DISAGREE_SHOWN),
    database
      .with(mine, theirs)
      .select({ filmRowId: films.id, ...FILM_SHOWN_COLUMNS, theirs: theirs.rating })
      .from(theirs)
      .innerJoin(films, eq(films.id, theirs.filmId))
      .where(
        and(
          sql`${theirs.rating} >= ${SHARED_LOVED_MIN_RATING}`,
          // Only for a reader who has rated something where others can see: otherwise there is no "you" to set beside them.
          sql`exists (select 1 from ${mine})`,
          // Any log of the reader's own, private ones too. This is only ever shown to the reader.
          sql`not exists (select 1 from ${logs} as ${anyLogOfMine} where ${anyLogOfMine.userId} = ${readerId} and ${anyLogOfMine.filmId} = ${theirs.filmId})`,
        ),
      )
      .orderBy(sql`${theirs.rating} desc`, sql`${theirs.watchedOn} desc nulls last`, films.title, films.id)
      .limit(SHARED_SHELF_FILMS),
  ]);

  const reviews = await reviewsOf(readerId, username, [...bothLoved, ...disagree].map((row) => row.filmRowId));
  return {
    total: counts.total,
    bothLoved: toSharedFilms(bothLoved, reviews),
    bothLovedTotal: counts.bothLoved,
    newToYou: newToYou.map((row): LovedFilm => ({ film: filmOf(row), theirs: Number(row.theirs) })),
    disagree: toSharedFilms(disagree, reviews),
    disagreeTotal: counts.disagree,
  };
}

/**
 * One page of every film the reader and this person both rated, in alphabetical order, SHARED_PAGE_SIZE at a
 * time. A page past the last is empty. Null when the reader may not be shown that person at all, and for the
 * reader's own username.
 */
export async function sharedPageWith(readerId: string, username: string, page: number): Promise<SharedPageAnswer | null> {
  const { database, mine, theirs } = bothRatings(readerId, username);
  const [person] = await database.select({ id: profiles.id }).from(profiles).where(thisPerson(readerId, username));
  if (!person || person.id === readerId) return null;

  const [[{ total }], rows] = await Promise.all([
    database.with(mine, theirs).select({ total: sql<number>`count(*)::int` }).from(mine).innerJoin(theirs, eq(theirs.filmId, mine.filmId)),
    database
      .with(mine, theirs)
      .select({ filmRowId: films.id, ...FILM_SHOWN_COLUMNS, yours: mine.rating, theirs: theirs.rating })
      .from(mine)
      .innerJoin(theirs, eq(theirs.filmId, mine.filmId))
      .innerJoin(films, eq(films.id, mine.filmId))
      .orderBy(films.title, films.year, films.id)
      .limit(SHARED_PAGE_SIZE)
      .offset((page - 1) * SHARED_PAGE_SIZE),
  ]);

  const reviews = await reviewsOf(readerId, username, rows.map((row) => row.filmRowId));
  return { total, page, pages: Math.max(1, Math.ceil(total / SHARED_PAGE_SIZE)), films: toSharedFilms(rows, reviews) };
}

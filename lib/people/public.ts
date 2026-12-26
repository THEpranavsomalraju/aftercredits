import "server-only";
import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { films, logs, profiles } from "@/lib/db/schema";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { FILM_SHOWN_COLUMNS, LOG_IS_SHOWN, NEWEST_FIRST, PERSON_REVIEW_COLUMNS, toPersonReview, toShownFilm } from "./profile";
import { PERSON_IS_PUBLIC } from "./readable";
import type { PersonReview, PersonShown, PublicLog } from "./shown";

// The public parts of a person's profile, for a visitor who is not signed in (#297): who they are, what they
// watched lately and the reviews they published. Their favourites and public lists are read beside these, by
// favouritesForVisitors (lib/favourites/database.ts) and listsForVisitors (lib/lists/public.ts).
//
// NO FUNCTION HERE TAKES A READER. There is nobody to name: no id comes in, no session is read, and nothing in
// an answer depends on who asked. So one visitor's answer is every visitor's, and nothing a signed-in reader is
// shown (whether they follow the person, "You and them", a count) can be built here.
//
// EVERY STATEMENT CARRIES thisPublicPerson BELOW, which is PERSON_IS_PUBLIC (lib/people/readable.ts) on the
// profile the username names. A username nobody has, a person who has not chosen one and a person who hid their
// page from visitors (#321) are the same thing here: the query finds no row.
//
// What is private never leaves the database: a log that is "only me" is left out by LOG_IS_SHOWN, a review by
// REVIEW_IS_PUBLIC, and the columns are the fixed lists below. Nothing is kept in a cache, so a review made
// private is gone from the very next request. They throw when the database cannot be reached.

/** The profile a username names, when a visitor may be shown that person. The profiles row in the query is theirs. */
function thisPublicPerson(username: string): SQL | undefined {
  return and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), PERSON_IS_PUBLIC);
}

/**
 * THE SEAM FOR A PRIVATE-LOG SWITCH (#297, decision 5), which is not built. Whether a person's log, and so
 * "Recently watched", is open to a visitor. Nobody can close only that, so it is true of everyone. If
 * `profiles.log_private` lands, this becomes `not ${profiles.logPrivate}` and "Recently watched" leaves the
 * public page of everyone who turned it on: recentLogsForVisitors is the only read here that shows a log, and
 * it carries this. Published reviews, favourites and public lists would stay.
 *
 * The switch that hides the WHOLE page from visitors (#321) is not this: it is in PERSON_IS_PUBLIC
 * (lib/people/readable.ts), which every read for a visitor carries.
 */
export const LOG_IS_OPEN_TO_VISITORS = sql<boolean>`true`;

/**
 * Who a person is, as a visitor is shown them. No count of films: that is on the signed-in page only, so it is
 * not a column here and is never read.
 */
export type PersonForVisitors = Omit<PersonShown, "filmsLogged">;

/**
 * THE ONLY COLUMNS OF A PROFILE A VISITOR IS GIVEN. What the person typed about themselves and the name of their
 * picture (#371), and nothing else: no account id, no show_counts, no moment they joined, and nothing about who
 * follows whom.
 */
const VISITOR_PERSON_COLUMNS = {
  username: profiles.username,
  displayName: profiles.displayName,
  picture: PICTURE_OF_PERSON,
  pronouns: profiles.pronouns,
  about: profiles.about,
  link: profiles.link,
};

/** Who has this username, as a visitor may be shown them, or null: for a username nobody has, for text that could never be one, and for a person who hid their page from visitors. */
export async function personForVisitors(username: string): Promise<PersonForVisitors | null> {
  const [row] = await getDatabase().select(VISITOR_PERSON_COLUMNS).from(profiles).where(thisPublicPerson(username));
  if (!row || row.username === null) return null;
  return {
    username: row.username,
    displayName: row.displayName ?? displayNameFrom(row.username),
    ...(row.picture && { picture: row.picture }),
    pronouns: row.pronouns || null,
    about: row.about || null,
    link: row.link || null,
  };
}

/** A log in "Recently watched", as a visitor is shown it. */
export type RecentLogForVisitors = Pick<PublicLog, "id" | "film" | "rating" | "didNotFinish"> & { watchedOn: string };

/**
 * THE ONLY COLUMNS OF A LOG A VISITOR IS GIVEN: the film, the day, the rating and "Did not finish". Fewer than a
 * signed-in reader's (PUBLIC_LOG_COLUMNS): no rewatch, no word on whether it was reviewed. And none of
 * watched_with, tags, place, details_line, how_watched, cut, version_note, import_id, only_me, review or
 * review_private. A column that is not here cannot leak.
 */
const VISITOR_LOG_COLUMNS = {
  id: logs.id,
  ...FILM_SHOWN_COLUMNS,
  watchedOn: logs.watchedOn,
  rating: logs.rating,
  didNotFinish: logs.didNotFinish,
};

/**
 * The newest few logs of a person, for "Recently watched" on their public page: at most `atMost`, the newest
 * watch day first, and only logs with a watch day. There is no next page: the whole log needs an account.
 * Null when a visitor may not be shown that person at all. Empty for a person whose logs are all "only me",
 * exactly as for one who logged nothing, and for one whose log is not open to visitors.
 */
export async function recentLogsForVisitors(username: string, atMost: number): Promise<RecentLogForVisitors[] | null> {
  const database = getDatabase();
  const [person] = await database.select({ username: profiles.username }).from(profiles).where(thisPublicPerson(username));
  if (!person) return null;

  const rows = await database
    .select(VISITOR_LOG_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPublicPerson(username), LOG_IS_OPEN_TO_VISITORS, LOG_IS_SHOWN, isNotNull(logs.watchedOn)))
    .orderBy(...NEWEST_FIRST)
    .limit(atMost);

  return rows.map((row) => ({
    id: row.id,
    film: toShownFilm(row),
    watchedOn: row.watchedOn ?? "",
    // The numeric column comes back as text.
    ...(row.rating !== null && { rating: Number(row.rating) }),
    didNotFinish: row.didNotFinish,
  }));
}

/**
 * The newest few reviews a person has published, for their public page: at most `atMost`, the newest watch day
 * first, read with the same fixed columns a signed-in reader's are (PERSON_REVIEW_COLUMNS). A review kept
 * private, one on a log that is "only me", and one an admin took down are never found (REVIEW_IS_PUBLIC). There
 * is no next page. Null when a visitor may not be shown that person at all.
 */
export async function reviewsForVisitors(username: string, atMost: number): Promise<PersonReview[] | null> {
  const database = getDatabase();
  const [person] = await database.select({ username: profiles.username }).from(profiles).where(thisPublicPerson(username));
  if (!person) return null;

  const rows = await database
    .select(PERSON_REVIEW_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(thisPublicPerson(username), LOG_IS_SHOWN, REVIEW_IS_PUBLIC))
    .orderBy(...NEWEST_FIRST)
    .limit(atMost);

  return rows.map(toPersonReview);
}

import "server-only";
import { and, eq, isNotNull, ne, sql, type SQL } from "drizzle-orm";
import { LATELY_PAGE_SIZE, REVIEW_OPENING_CHARS, WRITTEN_THIS_WEEK_DAYS, WRITTEN_THIS_WEEK_READ, WRITTEN_THIS_WEEK_SHOWN } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, follows, logs, profiles } from "@/lib/db/schema";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { after } from "@/lib/reviews/saved";
import { writeCursor, type ReviewsCursor } from "@/lib/reviews/wire";
import { LOG_IS_SHOWN, NEWEST_FIRST, PUBLIC_LOG_COLUMNS, toPublicLog } from "./profile";
import { personCanBeReadBy } from "./readable";
import type { Watch } from "./shown";

// What other people watched, for the People page and the home page: the watches of the people a reader follows
// ("Lately"), and the reviews anyone published of a film watched this week, for a reader who follows nobody.
//
// Every function takes the reader's id first, the one requireUser() gave. EVERY STATEMENT HERE CARRIES
// personCanBeReadBy (lib/people/readable.ts) AND LOG_IS_SHOWN (lib/people/profile.ts): a person with no username,
// a person a block stands between in either direction, and a log that is "only me" are never found. Nothing is
// read first and filtered after.
//
// The columns are PUBLIC_LOG_COLUMNS, the same fixed list a person's profile gives, and two more: whose log it
// is, and OPENING below. So who a film was watched with, tags and the details line cannot be here.
//
// Nothing is kept in a cache. They throw when the database cannot be reached. The caller decides what is said.

/**
 * The first line of a review, cut short, and only when the reader may read the review (REVIEW_IS_PUBLIC) and its
 * writer did not mark it as a spoiler. A private review, a removed one and a spoiler all give null: none of
 * their words leave the database.
 */
export const OPENING = sql<string | null>`(
  case when ${REVIEW_IS_PUBLIC} and not ${logs.spoilers}
    then left(split_part(${logs.review}, E'\\n', 1), ${REVIEW_OPENING_CHARS}::int)
  end
)`;

/** THE ONLY COLUMNS OF A WATCH THAT LEAVE THE DATABASE: what a profile gives of a log, whose it is, and OPENING. */
export const WATCH_COLUMNS = {
  ...PUBLIC_LOG_COLUMNS,
  username: profiles.username,
  displayName: profiles.displayName,
  opening: OPENING,
};

type WatchRow = Parameters<typeof toPublicLog>[0] & { username: string | null; displayName: string | null; opening: string | null; madeAt: string };

function toWatch(row: WatchRow): Watch {
  // personCanBeReadBy leaves out a person with no username, so there is always one.
  const username = row.username ?? "";
  return {
    ...toPublicLog(row),
    by: { username, displayName: row.displayName ?? displayNameFrom(username) },
    ...(row.opening && { opening: row.opening }),
  };
}

export type LatelyPage = { watches: Watch[]; next: string | null };

type LatelyAsked = {
  /** Only this person's watches. Someone the reader does not follow gives none. */
  by?: string;
  /** Where the page before ended. */
  after?: ReviewsCursor;
  /** How many watches at most. A page (LATELY_PAGE_SIZE) when left out, and never more than one. */
  atMost?: number;
};

/**
 * One page of what the people this reader follows watched: the newest watch day first, LATELY_PAGE_SIZE at a
 * time. Only the logs others are shown, and only of people the reader follows now and may still be shown: an
 * unfollow, a block and a log made "only me" are all in force from the next request. A log with no watch day is
 * left out, because it cannot be put under a day.
 *
 * A reader who follows nobody gets no watches. It is never anyone else's.
 */
export async function latelyFor(readerId: string, asked: LatelyAsked = {}): Promise<LatelyPage> {
  const size = Math.min(asked.atMost ?? LATELY_PAGE_SIZE, LATELY_PAGE_SIZE);
  const thisPerson: SQL | undefined = asked.by === undefined ? undefined : eq(sql`lower(${profiles.username})`, asked.by.toLowerCase());
  const rows = await getDatabase()
    .select(WATCH_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    // Whose logs these are is decided here, by the reader's own follows and nothing the browser sent.
    .innerJoin(follows, and(eq(follows.followeeId, logs.userId), eq(follows.followerId, readerId)))
    .where(and(personCanBeReadBy(readerId), LOG_IS_SHOWN, isNotNull(logs.watchedOn), thisPerson, asked.after && after(asked.after)))
    .orderBy(...NEWEST_FIRST)
    // One more than a page holds. It says whether there is a next page, and is not given out.
    .limit(size + 1);

  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  return {
    watches: page.map(toWatch),
    next: rows.length > page.length ? writeCursor({ watchedOn: last.watchedOn, madeAt: last.madeAt, id: last.id }) : null,
  };
}

/**
 * Reviews anyone published of a film they watched in the last WRITTEN_THIS_WEEK_DAYS days, newest watch day
 * first, one a person, at most WRITTEN_THIS_WEEK_SHOWN. Never the reader's own. For a reader who follows nobody,
 * so the People page has something to read.
 *
 * It goes by the watch day and not by when the words were typed, so a history brought in from a file, with
 * years of reviews made in one minute, is not all "this week".
 *
 * Only the newest WRITTEN_THIS_WEEK_READ are looked at, so a person who wrote that many this week can crowd out
 * the rest. Nobody is ranked: the order is the watch day and nothing else.
 */
export async function writtenThisWeek(readerId: string): Promise<Watch[]> {
  const rows = await getDatabase()
    .select(WATCH_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(
      and(
        personCanBeReadBy(readerId),
        ne(logs.userId, readerId),
        LOG_IS_SHOWN,
        REVIEW_IS_PUBLIC,
        sql`${logs.watchedOn} >= current_date - ${WRITTEN_THIS_WEEK_DAYS}::int`,
        // A day ahead of the server's own, for a person whose evening is already tomorrow there.
        sql`${logs.watchedOn} <= current_date + 1`,
      ),
    )
    .orderBy(...NEWEST_FIRST)
    .limit(WRITTEN_THIS_WEEK_READ);

  const seen = new Set<string>();
  return rows
    .map(toWatch)
    .filter((watch) => {
      if (seen.has(watch.by.username)) return false;
      seen.add(watch.by.username);
      return true;
    })
    .slice(0, WRITTEN_THIS_WEEK_SHOWN);
}

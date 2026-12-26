import "server-only";
import { and, desc, eq, inArray, isNotNull, ne, not, sql } from "drizzle-orm";
import {
  THROUGH_FILM_FILMS_TRIED,
  THROUGH_FILM_GROUPS_SHOWN,
  THROUGH_FILM_LOGS_READ,
  THROUGH_FILM_PEOPLE_SHOWN,
  THROUGH_FILM_THEIR_MIN_RATING,
  THROUGH_FILM_YOUR_MIN_RATING,
} from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, follows, logs, profiles } from "@/lib/db/schema";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { OPENING } from "./lately";
import { FILM_SHOWN_COLUMNS, toShownFilm } from "./profile";
import { personCanBeReadBy } from "./readable";
import type { ThroughFilm } from "./shown";

// "Because you loved <film>": people a reader does not follow yet, reached through a film both rated highly.
//
// Worked out on request, from the logs as they are, with nothing stored:
//
// 1. The reader's own films rated THROUGH_FILM_YOUR_MIN_RATING or more, the newest logged first, at most
//    THROUGH_FILM_FILMS_TRIED of them. One read of the reader's own logs (the index on user_id, film_id).
// 2. For each of those films, its newest THROUGH_FILM_LOGS_READ logs by other people that are not "only me" and
//    rate it THROUGH_FILM_THEIR_MIN_RATING or more (the index on film_id). Of those, the ones whose writer this
//    reader may be shown (personCanBeReadBy) and does not follow.
//
// So a page costs one read and at most THROUGH_FILM_FILMS_TRIED more, each of one film's logs. For a film with
// very many logs that read sorts them all to find the newest: an index on (film_id, created_at) would end that
// (docs/LATER.md). A person who is past the newest THROUGH_FILM_LOGS_READ logs of a film is not found.
//
// NOBODY IS RANKED. The people of a film come in the order they logged it, newest first, and nothing about how
// many follow them or how much they wrote is read.

type Candidate = { username: string | null; displayName: string | null; picture: string | null; rating: string | null; opening: string | null; reviewed: boolean; id: string };

/** The people of one film: its newest highly rated logs that this reader may be shown, by people they do not follow. */
async function lovedItToo(readerId: string, filmId: string): Promise<Candidate[]> {
  const database = getDatabase();
  const newest = database
    .select({ id: logs.id })
    .from(logs)
    .where(and(eq(logs.filmId, filmId), ne(logs.userId, readerId), not(logs.onlyMe), sql`${logs.rating} >= ${THROUGH_FILM_THEIR_MIN_RATING}`))
    .orderBy(desc(logs.createdAt), desc(logs.id))
    .limit(THROUGH_FILM_LOGS_READ);

  return database
    .select({
      id: logs.id,
      username: profiles.username,
      displayName: profiles.displayName,
      picture: PICTURE_OF_PERSON,
      rating: logs.rating,
      opening: OPENING,
      // Whether there are words the reader may read, and never whether there are words they may not.
      reviewed: REVIEW_IS_PUBLIC,
    })
    .from(logs)
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(
      and(
        inArray(logs.id, newest),
        // Asked again here, so a log made "only me" between the two parts of the statement is still left out.
        not(logs.onlyMe),
        personCanBeReadBy(readerId),
        sql`not exists (select 1 from ${follows} where ${follows.followerId} = ${readerId} and ${follows.followeeId} = ${logs.userId})`,
      ),
    )
    .orderBy(desc(logs.createdAt), desc(logs.id));
}

/**
 * At most THROUGH_FILM_GROUPS_SHOWN films the reader loved, each with at most THROUGH_FILM_PEOPLE_SHOWN people
 * who rated it highly too: never someone the reader follows, never across a block, never a person with no
 * username, and never from a log that is "only me". A film nobody else is found for is left out, and so the
 * answer is empty when there is nothing true to show. A person is named under one film only.
 */
export async function throughFilmsFor(readerId: string): Promise<ThroughFilm[]> {
  const lastLogged = sql`max(${logs.createdAt})`;
  const loved = await getDatabase()
    .select({ filmRowId: films.id, ...FILM_SHOWN_COLUMNS })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    // The reader's own logs, private ones too: this is only ever shown to them.
    .where(and(eq(logs.userId, readerId), sql`${logs.rating} >= ${THROUGH_FILM_YOUR_MIN_RATING}`, isNotNull(films.tmdbId)))
    .groupBy(films.id)
    .orderBy(sql`${lastLogged} desc`, films.id)
    .limit(THROUGH_FILM_FILMS_TRIED);

  const found = await Promise.all(loved.map((film) => lovedItToo(readerId, film.filmRowId)));

  const named = new Set<string>();
  const groups: ThroughFilm[] = [];
  for (const [at, film] of loved.entries()) {
    if (groups.length === THROUGH_FILM_GROUPS_SHOWN) break;
    const people: ThroughFilm["people"] = [];
    for (const row of found[at]) {
      if (people.length === THROUGH_FILM_PEOPLE_SHOWN) break;
      // A person's newest log of the film speaks for them, and they stand under the first film that finds them.
      if (row.username === null || row.rating === null || named.has(row.username)) continue;
      named.add(row.username);
      people.push({
        username: row.username,
        displayName: row.displayName ?? displayNameFrom(row.username),
        ...(row.picture && { picture: row.picture }),
        rating: Number(row.rating),
        ...(row.opening && { opening: row.opening }),
        ...(row.reviewed && { reviewId: row.id }),
      });
    }
    if (people.length > 0) groups.push({ film: toShownFilm(film), people });
  }
  return groups;
}

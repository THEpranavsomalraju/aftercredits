import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDatabase, logDatabaseFailure } from "@/lib/db";
import { films, logs, peopleCredits, profiles } from "@/lib/db/schema";
import { LOG_IS_SHOWN } from "@/lib/people/profile";
import { personCanBeReadBy } from "@/lib/people/readable";
import { displayNameFrom } from "@/lib/profile/random-username";
import { buildCard, type Card } from "./card";
import { filmsFromLogs, type CardFilmFacts, type CardLog } from "./films";

// Another person's "on film" card, for a reader who opens it from their profile.
//
// IT IS PRINTED FROM THE LOGS OTHERS ARE SHOWN AND FROM NOTHING ELSE. The query leaves out every log that is
// "only me" (LOG_IS_SHOWN in lib/people/profile.ts), so a film a person only logged privately is not in the
// card, in its count, or in anything the card says. The only columns of a log that are read are the film, the
// rating, the watch day, whether the person said it was a rewatch, whether they finished, and when the log was
// made: all of which their public log shows already. Who they watched with, their tags, the place and the
// details line are not read, so no finding can be made from them.
//
// The person is found with personCanBeReadBy in every statement, as everywhere a person is read. And the card
// counts their films out loud ("A print struck from 312 films."), so a person who turned "Show my counts" off
// has no card for anyone else.

const moment = (column: typeof logs.createdAt) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The names credited on a film in one role, in billing order. */
const credited = (role: "director" | "cinematography") => sql<string[]>`coalesce((
  select array_agg(${peopleCredits.name} order by ${peopleCredits.position})
  from ${peopleCredits}
  where ${peopleCredits.filmId} = ${films.id} and ${peopleCredits.role} = ${role}
), '{}')`;

/**
 * The card of the person this username names, as this reader may be shown it. Null when there is none to show:
 * the reader may not be shown the person, the person does not show their counts, or what they log in public is
 * fewer than CARD_MIN_FILMS films. Nothing tells these apart. Null as well when the database does not answer:
 * the profile is complete without the card.
 */
export async function cardOf(readerId: string, username: string): Promise<Card | null> {
  try {
    const rows = await readVisitorCardRows(readerId, username);
    // "still" is the audience a private log is left out for. None was read, so this is belt and braces.
    return rows && buildCard(filmsFromLogs(rows.logs, rows.films, "still"), { displayName: rows.displayName });
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
}

/** What a visitor's card is printed from. Exported for its test. */
export async function readVisitorCardRows(
  readerId: string,
  username: string,
): Promise<{ logs: CardLog[]; films: CardFilmFacts[]; displayName: string } | null> {
  const database = getDatabase();
  const theirs = and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), personCanBeReadBy(readerId), profiles.showCounts);
  const [person] = await database.select({ username: profiles.username, displayName: profiles.displayName }).from(profiles).where(theirs);
  if (!person || person.username === null) return null;

  // The rule is asked again with the logs, so a block or a log made private between the reads gives none of it.
  const shown = and(theirs, LOG_IS_SHOWN);
  const [viewings, logged] = await Promise.all([
    database
      .select({
        filmId: logs.filmId,
        rating: logs.rating,
        watchedOn: logs.watchedOn,
        rewatch: logs.rewatch,
        didNotFinish: logs.didNotFinish,
        loggedAt: moment(logs.createdAt),
      })
      .from(logs)
      .innerJoin(films, eq(films.id, logs.filmId))
      .innerJoin(profiles, eq(profiles.id, logs.userId))
      .where(shown),
    database
      .selectDistinctOn([films.id], {
        id: films.id,
        title: films.title,
        year: films.year,
        accent: films.accentHex,
        colour: sql<string | null>`${films.facts} ->> 'colour'`,
        countries: films.countries,
        directors: credited("director"),
        cinematographers: credited("cinematography"),
      })
      .from(logs)
      .innerJoin(films, eq(films.id, logs.filmId))
      .innerJoin(profiles, eq(profiles.id, logs.userId))
      .where(shown)
      .orderBy(films.id),
  ]);

  return {
    logs: viewings.map((log) => ({
      ...log,
      // The numeric column comes back as text.
      rating: log.rating === null ? null : Number(log.rating),
      onlyMe: false,
      // When a log was last changed is not read: a change to something only its owner sees must not move the
      // card's "Printed" day for anyone else. The day goes by when the newest log was made.
      changedAt: log.loggedAt,
    })),
    films: logged,
    displayName: person.displayName ?? displayNameFrom(person.username),
  };
}

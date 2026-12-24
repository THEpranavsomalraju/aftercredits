import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { getDatabase, logDatabaseFailure } from "@/lib/db";
import { films, logs, peopleCredits, profiles } from "@/lib/db/schema";
import { LOG_IS_SHOWN } from "@/lib/people/profile";
import { personCanBeReadBy } from "@/lib/people/readable";
import { displayNameFrom } from "@/lib/profile/random-username";
import { buildCard, type Card } from "./card";
import { fillCardFilms, type FillSources } from "./fill";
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
//
// ITS COLOURS COME THE SAME WAY THE OWNER'S DO. A line's colour is the one kept on the film's own row, read from
// its poster. A film saved in a hurry has none until somebody opens its page, or until its owner opens their own
// profile, which completes a few of their films after the page has gone out (lib/card/fill.ts). A reader who
// opens the profile of a person with a card does the same for the films of that person's public logs, so the
// next view prints with them. That writes a film's colour to the film's row, as opening the film's page would:
// it is a fact about the film, kept for everyone, and says nothing about who logged it. Films the person logged
// only in private are not completed by a visitor.

const moment = (column: typeof logs.createdAt) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The names credited on a film in one role, in billing order. */
const credited = (role: "director" | "cinematography") => sql<string[]>`coalesce((
  select array_agg(${peopleCredits.name} order by ${peopleCredits.position})
  from ${peopleCredits}
  where ${peopleCredits.filmId} = ${films.id} and ${peopleCredits.role} = ${role}
), '{}')`;

/** The profile a username names, when this reader may be shown that person and that person shows their counts. */
function theirProfile(readerId: string, username: string): SQL | undefined {
  return and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), personCanBeReadBy(readerId), profiles.showCounts);
}

/**
 * The card of the person a profile is of, for the page: cardOf, and after the page has gone out, the poster
 * colours and Wikidata's facts that the films of their public logs still lack (fillVisitorCardFilms). Only for a
 * person who has a card to show.
 */
export async function cardForVisitor(readerId: string, username: string): Promise<Card | null> {
  const card = await cardOf(readerId, username);
  if (card) after(() => fillVisitorCardFilms(readerId, username));
  return card;
}

/**
 * Completes some of the films a visitor's card of this person is printed from: the same work, by the same code
 * and with the same numbers, as a person's own profile does for their own films. Counted toward the reader's
 * "card-fill" limit. Never throws.
 */
export function fillVisitorCardFilms(readerId: string, username: string, sources?: FillSources): Promise<void> {
  const shownFilms = sql`${films.tmdbId} is not null and ${films.id} in (
    select ${logs.filmId} from ${logs} inner join ${profiles} on ${profiles.id} = ${logs.userId}
    where ${theirProfile(readerId, username)} and not ${logs.onlyMe}
  )`;
  return fillCardFilms(readerId, sources, shownFilms);
}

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
  const theirs = theirProfile(readerId, username);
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

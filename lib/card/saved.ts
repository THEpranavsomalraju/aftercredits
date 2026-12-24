import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { films, logs, peopleCredits, profiles } from "@/lib/db/schema";
import type { CardFilmFacts, CardLog } from "./films";

// Reads what a person's "You on film" card is printed from. Every statement here carries the person's id, and
// it is the id the sign-in gave, never one the browser sent. These throw when the database cannot be reached.

const moment = (column: typeof logs.createdAt | typeof logs.updatedAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The names credited on a film in one role, in billing order. */
const credited = (role: "director" | "cinematography") => sql<string[]>`coalesce((
  select array_agg(${peopleCredits.name} order by ${peopleCredits.position})
  from ${peopleCredits}
  where ${peopleCredits.filmId} = ${films.id} and ${peopleCredits.role} = ${role}
), '{}')`;

export type CardRows = {
  logs: CardLog[];
  films: CardFilmFacts[];
  /** The name the person chose to show. Null when they have chosen none. */
  displayName: string | null;
};

/**
 * One person's viewings and the films they are of. Who a film was seen with, where, and what was written are
 * not read at all, so nothing made from these rows can show them.
 */
export async function readCardRows(userId: string): Promise<CardRows> {
  const database = getDatabase();
  const [viewings, logged, [profile]] = await Promise.all([
    database
      .select({
        filmId: logs.filmId,
        rating: logs.rating,
        watchedOn: logs.watchedOn,
        rewatch: logs.rewatch,
        didNotFinish: logs.didNotFinish,
        onlyMe: logs.onlyMe,
        loggedAt: moment(logs.createdAt),
        changedAt: moment(logs.updatedAt),
      })
      .from(logs)
      .where(eq(logs.userId, userId)),
    database
      .select({
        id: films.id,
        title: films.title,
        year: films.year,
        accent: films.accentHex,
        posterPath: films.posterPath,
        colour: sql<string | null>`${films.facts} ->> 'colour'`,
        countries: films.countries,
        directors: credited("director"),
        cinematographers: credited("cinematography"),
      })
      .from(films)
      .where(sql`${films.id} in (select ${logs.filmId} from ${logs} where ${logs.userId} = ${userId})`),
    database.select({ displayName: profiles.displayName }).from(profiles).where(eq(profiles.id, userId)),
  ]);

  return {
    // The numeric column comes back as text.
    logs: viewings.map((log) => ({ ...log, rating: log.rating === null ? null : Number(log.rating) })),
    films: logged,
    displayName: profile?.displayName ?? null,
  };
}

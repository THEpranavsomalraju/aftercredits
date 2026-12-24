import "server-only";
import { and, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { CARD_FILL_BUDGET_MS, CARD_FILL_FACTS_PER_VIEW, CARD_FILL_POSTERS_AT_ONCE, CARD_FILL_POSTERS_PER_VIEW } from "@/lib/config";
import { getDatabase, logDatabaseFailure } from "@/lib/db";
import { films, logs } from "@/lib/db/schema";
import { overLimit } from "@/lib/limits";
import { posterAccent } from "@/lib/tmdb/poster-color";
import { fetchFilmFacts, isWikidataId } from "@/lib/wikidata/film";

// A film saved in a hurry for a log (lib/films/quick.ts) has no poster colour and nothing from Wikidata until
// somebody opens its page. A person who imports a history has thousands of those, and their card would print
// grey. So each time they open their own profile, a few of their films are completed here, after the page has
// been sent. The card they see next is printed from what is known by then.
//
// Nothing is asked of TMDB's API: a poster comes from its image server, and the facts from Wikidata, many films
// to a request. What is found is what opening the film's page would have saved, in the same columns.

/** What this needs from outside, so a test can stand in for the two services. */
export type FillSources = {
  posterColour: (posterPath: string) => Promise<string | null>;
  filmFacts: typeof fetchFilmFacts;
};

const REAL: FillSources = { posterColour: (path) => posterAccent(path), filmFacts: fetchFilmFacts };

/** The films this person has logged. Every query below is narrowed by it. */
const loggedBy = (userId: string) => sql`${films.id} in (select ${logs.filmId} from ${logs} where ${logs.userId} = ${userId})`;

/**
 * Completes some of the films in one person's log. Never throws: a film that cannot be completed now is tried
 * on a later view. It is counted toward the "card-fill" limit, so opening the profile over and over asks no more.
 *
 * `which` narrows it to other films than the whole log of `userId`: a reader who opens another person's card
 * completes the films of that person's public logs (lib/card/visitor.ts), counted toward the reader's own limit.
 */
export async function fillCardFilms(userId: string, sources: FillSources = REAL, which: SQL = loggedBy(userId)): Promise<void> {
  try {
    if ((await overLimit("card-fill", userId)) !== null) return;
    // A timer and not the clock: Next refuses a page that reads the time while it is being prepared.
    const time = { up: false };
    const timer = setTimeout(() => (time.up = true), CARD_FILL_BUDGET_MS);
    try {
      await readPosters(which, sources, time);
      if (!time.up) await askWikidata(which, sources);
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    logDatabaseFailure(error);
  }
}

/** Gives a colour to films that have a poster and no colour yet. */
async function readPosters(which: SQL, sources: FillSources, time: { up: boolean }): Promise<void> {
  const waiting = await getDatabase()
    .select({ id: films.id, posterPath: films.posterPath })
    .from(films)
    .where(and(isNull(films.accentHex), isNotNull(films.posterPath), which))
    .orderBy(films.id)
    .limit(CARD_FILL_POSTERS_PER_VIEW);

  async function readInTurn(): Promise<void> {
    for (let film = waiting.shift(); film !== undefined && !time.up; film = waiting.shift()) {
      const accent = film.posterPath === null ? null : await sources.posterColour(film.posterPath);
      if (accent === null) continue;
      // Only where there is still none, so a colour another request saved meanwhile is left alone.
      await getDatabase().update(films).set({ accentHex: accent }).where(and(eq(films.id, film.id), isNull(films.accentHex)));
    }
  }
  await Promise.all(Array.from({ length: CARD_FILL_POSTERS_AT_ONCE }, readInTurn));
}

/** Asks Wikidata about films nobody has asked it about, and saves what it says. */
async function askWikidata(which: SQL, sources: FillSources): Promise<void> {
  const waiting = await getDatabase()
    .select({ id: films.id, wikidataId: sql<string | null>`${films.facts} ->> 'wikidataId'` })
    .from(films)
    .where(and(sql`${films.facts} ->> 'extrasNotAsked' = 'true'`, which))
    .orderBy(films.id)
    .limit(CARD_FILL_FACTS_PER_VIEW);
  if (waiting.length === 0) return;

  const asked = waiting.flatMap((film) => (film.wikidataId && isWikidataId(film.wikidataId) ? [film.wikidataId] : []));
  const answered = asked.length === 0 ? new Map() : await sources.filmFacts(asked);
  // Null means Wikidata did not answer. The films stay as they are, to be asked about again.
  if (answered === null) return;

  for (const film of waiting) {
    const facts = film.wikidataId ? answered.get(film.wikidataId) : undefined;
    // The same keys a film page saves (toFilmColumns in lib/films/rows.ts), and only the ones the film has.
    const found = {
      ...(facts?.wikipediaTitle && { wikipediaTitle: facts.wikipediaTitle }),
      ...(facts?.aspectRatio && { aspectRatio: facts.aspectRatio }),
      ...(facts?.colour && { colour: facts.colour }),
      ...(facts?.awards && { awards: facts.awards }),
      ...(facts?.registryYear !== undefined && { registryYear: facts.registryYear }),
    };
    // The film has now been asked about. It stays marked incomplete only while its poster still has no colour.
    await getDatabase()
      .update(films)
      .set({
        facts: sql`case
          when ${films.accentHex} is not null or ${films.posterPath} is null
            then (${films.facts} - 'extrasNotAsked' - 'incomplete') || ${JSON.stringify(found)}::jsonb
          else (${films.facts} - 'extrasNotAsked') || ${JSON.stringify(found)}::jsonb
        end`,
      })
      .where(and(eq(films.id, film.id), sql`${films.facts} ->> 'extrasNotAsked' = 'true'`));
  }
}

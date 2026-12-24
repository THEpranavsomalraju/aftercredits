import "server-only";
import { inArray, sql } from "drizzle-orm";
import { databaseConfigured, getDatabase } from "@/lib/db";
import { films, peopleCredits } from "@/lib/db/schema";
import type { FilmDetail, FilmDetailsAnswer } from "@/lib/double-bills/details";
import { filmRowsFor } from "@/lib/logs/films";
import { idWithoutPage } from "@/lib/saved/model";
import { getFilm } from "./source";

// The director and running time of films a double bill names, by their TMDB ids. They come from where a film's
// page gets them: our database, which fetches a film it does not have from TMDB and saves it, or straight from
// TMDB (kept by "use cache") on a copy of the site with no database. Call this only for a signed-in person,
// with ids already checked to be TMDB ids, and after the rate limits.

/** A film's directors as one line, "Ana Reyes and Jun Sato", in billing order, as a film's page names them. */
const DIRECTORS = sql<string | null>`(
  select string_agg(${peopleCredits.name}, ' and ' order by ${peopleCredits.position})
  from ${peopleCredits}
  where ${peopleCredits.filmId} = ${films.id} and ${peopleCredits.role} = 'director'
)`;

/** The details of these films. Throws only when our own database fails. */
export async function getFilmDetails(tmdbIds: number[]): Promise<FilmDetailsAnswer> {
  const ids = [...new Set(tmdbIds)];
  if (!databaseConfigured()) return straightFromSource(ids);

  // A film we do not have is fetched and saved first, a few at a time and inside a budget of time (lib/films/quick.ts).
  const { rows, unavailable } = await filmRowsFor(ids);
  if (rows.size === 0) return { films: [], unavailable: [...unavailable] };
  const found = await getDatabase()
    .select({ tmdbId: films.tmdbId, runtime: films.runtime, director: DIRECTORS })
    .from(films)
    .where(inArray(films.tmdbId, [...rows.keys()]));
  return {
    films: found.flatMap((film) => (film.tmdbId === null ? [] : [{ tmdbId: film.tmdbId, director: film.director ?? "", runtime: Math.max(0, film.runtime ?? 0) }])),
    unavailable: [...unavailable],
  };
}

/** With no database: each film as its page would show it. A film that did not come cannot be told from one TMDB lacks, so it is asked for again later. */
async function straightFromSource(ids: number[]): Promise<FilmDetailsAnswer> {
  const asked = await Promise.all(
    ids.map(async (tmdbId): Promise<FilmDetail | null> => {
      const film = await getFilm(idWithoutPage(tmdbId)).catch(() => null);
      return film && { tmdbId, director: film.director, runtime: Math.max(0, Math.round(film.runtime)) };
    }),
  );
  return {
    films: asked.flatMap((film) => (film ? [film] : [])),
    unavailable: ids.filter((_, at) => asked[at] === null),
  };
}

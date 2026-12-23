import { TMDB_BACKDROP_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { starterTmdbIds } from "@/lib/demo/starter";
import type { Film } from "@/lib/films/types";
import { fetchFilmFacts, type FilmFacts } from "@/lib/wikidata/film";
import { fetchTmdbFilm, tmdbImageUrl, type TmdbFilm } from "./client";
import { posterAccent } from "./poster-color";

/**
 * A demo film with the real film's details laid over it.
 *
 * The id stays the demo's, so reviews, logs, and addresses keep working. The
 * demo's made-up score and rating count are still on the film here, and
 * getDevFilms (lib/films/dev.ts) takes them off before any page gets it. Where TMDB has nothing (no director, no runtime),
 * the demo's value stays too. A null accent keeps the demo's color. The
 * details (crew, cast, country) are only ever the real film's. The picture
 * facts, awards and registry year are Wikidata's, and a film it has nothing
 * for goes without them.
 */
export function overlayFilm(demo: Film, real: TmdbFilm, accent: string | null, facts?: FilmFacts): Film {
  const details = { ...real.details };
  if (facts?.aspectRatio) details.aspectRatio = facts.aspectRatio;
  if (facts?.colour) details.colour = facts.colour;
  if (facts?.awards) details.awards = facts.awards;
  if (facts?.registryYear !== undefined) details.registryYear = facts.registryYear;

  return {
    ...demo,
    title: real.title,
    year: real.year,
    director: real.director || demo.director,
    directors: real.directors,
    tmdbId: real.tmdbId,
    ...(real.wikidataId !== "" && { wikidataId: real.wikidataId }),
    ...(facts?.wikipediaTitle !== undefined && { wikipediaTitle: facts.wikipediaTitle }),
    runtime: real.runtime || demo.runtime,
    genre: real.genre || demo.genre,
    synopsis: real.synopsis || demo.synopsis,
    poster: real.posterPath ? tmdbImageUrl(real.posterPath, TMDB_POSTER_SIZE) : undefined,
    backdrop: real.backdropPath ? tmdbImageUrl(real.backdropPath, TMDB_BACKDROP_SIZE) : undefined,
    accent: accent ?? demo.accent,
    ...(real.rating && { tmdbRating: real.rating }),
    details,
  };
}

/** The starter films, and whether everything about them could be loaded. */
export type StarterFilms = {
  films: Film[];
  /** False when Wikidata did not answer, so the films are real but have no aspect ratio, color or awards. */
  complete: boolean;
};

/**
 * The development starter set: every demo film as its real TMDB film.
 *
 * Throws if any film fails to load from TMDB, so the caller can show the demo
 * films instead of a mix of real and made-up ones. Wikidata failing throws
 * nothing: its facts are extras, and the films show without them.
 */
export async function loadStarterFilms(
  token: string,
  // Passed in so tests can run without sharp or the network.
  accentOf: (posterPath: string) => Promise<string | null> = posterAccent,
): Promise<StarterFilms> {
  const loaded = await Promise.all(
    demoFilms.map(async (demo) => {
      const tmdbId = starterTmdbIds[demo.id];
      if (tmdbId === undefined) return { demo };

      const real = await fetchTmdbFilm(tmdbId, token);
      const accent = real.posterPath ? await accentOf(real.posterPath) : null;
      return { demo, real, accent };
    }),
  );

  // Every film's facts in one request, because Wikidata allows only a few requests a minute.
  const wikidataIds = loaded.flatMap((one) => (one.real?.wikidataId ? [one.real.wikidataId] : []));
  const facts = await fetchFilmFacts(wikidataIds);

  const films = loaded.map(({ demo, real, accent }) =>
    real ? overlayFilm(demo, real, accent, facts?.get(real.wikidataId)) : demo,
  );
  return { films, complete: facts !== null };
}

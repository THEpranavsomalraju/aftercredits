import { TMDB_BACKDROP_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { starterTmdbIds } from "@/lib/demo/starter";
import type { Film } from "@/lib/films/types";
import { fetchTmdbFilm, tmdbImageUrl, type TmdbFilm } from "./client";
import { posterAccent } from "./poster-color";

/**
 * A demo film with the real film's details laid over it.
 *
 * The id, score, and rating count stay the demo's, so reviews, logs, and
 * addresses keep working. Where TMDB has nothing (no director, no runtime),
 * the demo's value stays too. A null accent keeps the demo's color. The
 * details (crew, cast, country) are only ever the real film's.
 */
export function overlayFilm(demo: Film, real: TmdbFilm, accent: string | null): Film {
  return {
    ...demo,
    title: real.title,
    year: real.year,
    director: real.director || demo.director,
    directors: real.directors,
    tmdbId: real.tmdbId,
    runtime: real.runtime || demo.runtime,
    genre: real.genre || demo.genre,
    synopsis: real.synopsis || demo.synopsis,
    poster: real.posterPath ? tmdbImageUrl(real.posterPath, TMDB_POSTER_SIZE) : undefined,
    backdrop: real.backdropPath ? tmdbImageUrl(real.backdropPath, TMDB_BACKDROP_SIZE) : undefined,
    accent: accent ?? demo.accent,
    details: real.details,
  };
}

/**
 * The development starter set: every demo film as its real TMDB film.
 *
 * Throws if any film fails to load, so the caller can show the demo films
 * instead of a mix of real and made-up ones.
 */
export async function loadStarterFilms(
  token: string,
  // Passed in so tests can run without sharp or the network.
  accentOf: (posterPath: string) => Promise<string | null> = posterAccent,
): Promise<Film[]> {
  return Promise.all(
    demoFilms.map(async (demo) => {
      const tmdbId = starterTmdbIds[demo.id];
      if (tmdbId === undefined) return demo;

      const real = await fetchTmdbFilm(tmdbId, token);
      const accent = real.posterPath ? await accentOf(real.posterPath) : null;
      return overlayFilm(demo, real, accent);
    }),
  );
}

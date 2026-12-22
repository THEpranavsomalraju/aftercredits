import { z } from "zod";
import { TMDB_TIMEOUT_MS } from "@/lib/config";

// Talks to TMDB (themoviedb.org), where film details and images come from.
// Server only: the token is secret, so never import this file from a client component.

const API_URL = "https://api.themoviedb.org/3";
const IMAGE_URL = "https://image.tmdb.org/t/p";

/** The secret TMDB token from .env.local, or "" on a machine that has none. */
export function tmdbToken(): string {
  return process.env.TMDB_READ_TOKEN ?? "";
}

/** The full address of a TMDB image. The path comes from TMDB and starts with a slash. */
export function tmdbImageUrl(path: string, size: string): string {
  return `${IMAGE_URL}/${size}${path}`;
}

// The parts of TMDB's film answer that we use. Anything else it sends is ignored.
const filmSchema = z.object({
  id: z.number(),
  title: z.string().min(1),
  // "1982-06-25". Empty when TMDB has no date, which we treat as a film we cannot show.
  release_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  runtime: z.number().nullable(),
  overview: z.string(),
  genres: z.array(z.object({ name: z.string() })),
  poster_path: z.string().startsWith("/").nullable(),
  backdrop_path: z.string().startsWith("/").nullable(),
  credits: z.object({
    crew: z.array(z.object({ job: z.string(), name: z.string() })),
  }),
});

/** A film as TMDB describes it, in our own words. */
export type TmdbFilm = {
  tmdbId: number;
  title: string;
  year: number;
  /** Runtime in minutes. 0 when TMDB does not know it. */
  runtime: number;
  /** The first genre TMDB lists. "" when it lists none. */
  genre: string;
  synopsis: string;
  /** "" when TMDB credits no director. Two directors are joined with "and". */
  director: string;
  posterPath: string | null;
  backdropPath: string | null;
};

/** Checks a TMDB film answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toTmdbFilm(answer: unknown): TmdbFilm {
  const film = filmSchema.parse(answer);
  const directors = film.credits.crew.filter((person) => person.job === "Director").map((person) => person.name);

  return {
    tmdbId: film.id,
    title: film.title,
    year: Number(film.release_date.slice(0, 4)),
    runtime: film.runtime ?? 0,
    genre: film.genres[0]?.name ?? "",
    synopsis: film.overview,
    director: directors.join(" and "),
    posterPath: film.poster_path,
    backdropPath: film.backdrop_path,
  };
}

/** Fetches one film, with its credits, by its TMDB id. Throws when TMDB does not answer with a film. */
export async function fetchTmdbFilm(tmdbId: number, token: string): Promise<TmdbFilm> {
  const response = await fetch(`${API_URL}/movie/${tmdbId}?append_to_response=credits`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`TMDB answered ${response.status} for film ${tmdbId}`);
  return toTmdbFilm(await response.json());
}

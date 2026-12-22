import { z } from "zod";
import { FILM_CAST_SHOWN, FILM_CREW_PER_ROLE, TMDB_TIMEOUT_MS } from "@/lib/config";
import type { FilmDetails } from "@/lib/films/types";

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
  // The title in the film's own language, and that language as a two-letter code: "fr".
  original_title: z.string().optional(),
  original_language: z.string().optional(),
  production_countries: z.array(z.object({ name: z.string() })).optional(),
  credits: z.object({
    crew: z.array(z.object({ job: z.string(), name: z.string() })),
    // "order" is the billing order: 0 is the first name on the poster.
    cast: z.array(z.object({ name: z.string(), order: z.number() })).optional(),
  }),
});

type Crew = z.infer<typeof filmSchema>["credits"]["crew"];

// TMDB's names for the jobs we show. They are not documented, so these come from its real answers.
const CINEMATOGRAPHY_JOBS = ["Director of Photography"];
const EDITING_JOBS = ["Editor"];
const COMPOSER_JOBS = ["Original Music Composer"];
// Older films often credit the score as plain "Music". Newer ones also use it for people who are not the composer.
const MUSIC_JOBS = ["Music"];
// In this order, so the people who wrote the script come before the people who had the idea.
const WRITING_JOBS = ["Screenplay", "Writer", "Story"];

const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

/**
 * The names of the people who did one of these jobs, each name once.
 * At most FILM_CREW_PER_ROLE names, in the order of the jobs given.
 */
export function crewWith(crew: Crew, jobs: string[]): string[] {
  const names = jobs.flatMap((job) => crew.filter((person) => person.job === job).map((person) => person.name));
  return [...new Set(names)].slice(0, FILM_CREW_PER_ROLE);
}

/** A language code as an English name: "fr" gives "French". "" for a code that is not a known language. */
export function languageName(code: string): string {
  try {
    return languageNames.of(code) ?? "";
  } catch {
    // Intl throws on text that is not shaped like a language code, such as "".
    return "";
  }
}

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
  details: FilmDetails;
};

/** Checks a TMDB film answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toTmdbFilm(answer: unknown): TmdbFilm {
  const film = filmSchema.parse(answer);
  const directors = film.credits.crew.filter((person) => person.job === "Director").map((person) => person.name);
  const composers = crewWith(film.credits.crew, COMPOSER_JOBS);
  const cast = [...(film.credits.cast ?? [])].sort((a, b) => a.order - b.order);
  const originalTitle = film.original_title ?? "";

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
    details: {
      cinematography: crewWith(film.credits.crew, CINEMATOGRAPHY_JOBS),
      editing: crewWith(film.credits.crew, EDITING_JOBS),
      music: composers.length > 0 ? composers : crewWith(film.credits.crew, MUSIC_JOBS),
      writing: crewWith(film.credits.crew, WRITING_JOBS),
      cast: cast.slice(0, FILM_CAST_SHOWN).map((person) => person.name),
      countries: (film.production_countries ?? []).map((country) => country.name),
      language: languageName(film.original_language ?? ""),
      originalTitle: originalTitle === film.title ? "" : originalTitle,
    },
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

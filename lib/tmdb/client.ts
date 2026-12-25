import { z } from "zod";
import {
  FILM_CAST_SHOWN,
  FILM_CREW_PER_ROLE,
  TMDB_ATTEMPT_TIMEOUT_MS,
  TMDB_AVERAGE_MAX,
  TMDB_MAX_ATTEMPTS,
  TMDB_RETRY_WAIT_MS,
  TMDB_TIMEOUT_MS,
} from "@/lib/config";
import type { CrewMember, CrewRole } from "@/lib/films/crew";
import type { CastMember, FilmDetails, TmdbRating } from "@/lib/films/types";
import { isWikidataId } from "@/lib/wikidata/film";
import { earliestPremiere, festivalPremiere, type Release } from "./premiere";

// Talks to TMDB (themoviedb.org), where film details and images come from.
// Server only: the token is secret, so never import this file from a client component.

const API_URL = "https://api.themoviedb.org/3";

/** The secret TMDB token from .env.local, or "" on a machine that has none. */
export function tmdbToken(): string {
  return process.env.TMDB_READ_TOKEN ?? "";
}

// Kept in a file of its own, so a component can build an image address without this file and its token.
export { tmdbImageUrl } from "./image";

/** The path of a person's photo. An extra, so a missing one, and one we cannot read, both count as no photo. */
export const photoPathSchema = z.string().startsWith("/").nullish().catch(null);

// The parts of TMDB's film answer that we use. Anything else it sends is ignored.
const filmSchema = z.object({
  id: z.number(),
  // True for a film TMDB marks as adult content. We never save one.
  adult: z.boolean().optional(),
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
  // The public average, from 0 to 10, and how many people voted. Extras, so one we cannot read counts as none.
  vote_average: z.number().min(0).max(TMDB_AVERAGE_MAX).optional().catch(undefined),
  vote_count: z.number().int().min(0).optional().catch(undefined),
  credits: z.object({
    // "id" is TMDB's id for the person, which the crew screen is opened with.
    crew: z.array(z.object({ id: z.number(), job: z.string(), name: z.string() })),
    // "order" is the billing order: 0 is the first name on the poster. "character" is who they play.
    cast: z
      .array(
        z.object({
          id: z.number(),
          name: z.string(),
          order: z.number(),
          character: z.string().optional().catch(undefined),
          profile_path: photoPathSchema,
        }),
      )
      .optional(),
  }),
  // The film's ids on other sites. We read the Wikidata one: "Q34414". TMDB has none for some films.
  external_ids: z.object({ wikidata_id: z.string().nullish() }).optional(),
  // Every release of the film, country by country. These are extras, so a list we cannot read counts as no list.
  release_dates: z
    .object({
      results: z.array(
        z.object({
          release_dates: z.array(
            // "release_date" is a day and a time: "1954-08-22T00:00:00.000Z". "type" 1 is a premiere.
            z.object({ type: z.number(), release_date: z.string(), note: z.string().nullish() }),
          ),
        }),
      ),
    })
    .optional()
    .catch(undefined),
});

type Crew = z.infer<typeof filmSchema>["credits"]["crew"];

// TMDB's names for the jobs we show. They are not documented, so these come from its real answers.
const DIRECTOR_JOBS = ["Director"];
const CINEMATOGRAPHY_JOBS = ["Director of Photography"];
const EDITING_JOBS = ["Editor"];
const COMPOSER_JOBS = ["Original Music Composer"];
// Older films often credit the score as plain "Music". Newer ones also use it for people who are not the composer.
const MUSIC_JOBS = ["Music"];
// In this order, so the people who wrote the script come before the people who had the idea.
const WRITING_JOBS = ["Screenplay", "Writer", "Story"];

/**
 * Every TMDB job that counts toward each role. A person's films are picked with the same lists as a film's crew.
 * Music takes both kinds of credit, because a person's list of films cannot tell which one a film page showed.
 */
export const JOBS_BY_ROLE: Record<CrewRole, string[]> = {
  director: DIRECTOR_JOBS,
  cinematography: CINEMATOGRAPHY_JOBS,
  editing: EDITING_JOBS,
  music: [...COMPOSER_JOBS, ...MUSIC_JOBS],
  writing: WRITING_JOBS,
};

const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

/**
 * The people who did one of these jobs, each person once.
 * At most FILM_CREW_PER_ROLE people, in the order of the jobs given.
 */
export function crewWith(crew: Crew, jobs: string[]): CrewMember[] {
  const people = jobs.flatMap((job) => crew.filter((person) => person.job === job));
  const seen = new Set<number>();
  const once: CrewMember[] = [];
  for (const person of people) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    once.push({ id: person.id, name: person.name });
  }
  return once.slice(0, FILM_CREW_PER_ROLE);
}

/** Every release in every country as one flat list, leaving out any whose date is not a day we can read. */
function releasesOf(releaseDates: z.infer<typeof filmSchema>["release_dates"]): Release[] {
  const all = (releaseDates?.results ?? []).flatMap((country) => country.release_dates);
  return all.flatMap((release) => {
    const date = release.release_date.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    return [{ type: release.type, date, note: release.note ?? "" }];
  });
}

/**
 * The codes TMDB files films under that the standard list of languages (Intl.DisplayNames) cannot name as TMDB
 * means them, each with TMDB's own English name for it (#355):
 * - "cn" is TMDB's own code for Cantonese. The standard list has no such code, so it gave no name at all.
 * - "sh" is Serbo-Croatian, a code the standard has withdrawn. The list reads it as "Serbian (Latin)".
 * - "mo" is Moldovan, withdrawn too. The list reads it as Romanian, which TMDB files under "ro".
 * - "tw" is Twi. The list reads it as Akan, which TMDB files under "ak".
 *
 * Found by naming every code of TMDB's /configuration/languages with the standard list and reading what came out
 * missing, or under a name another of TMDB's codes already has. Do the same again before adding to this.
 * "xx" is TMDB's code for a film with no language. It is left without a name on purpose.
 */
const TMDB_OWN_LANGUAGES = new Map([
  ["cn", "Cantonese"],
  ["sh", "Serbo-Croatian"],
  ["mo", "Moldovan"],
  ["tw", "Twi"],
]);

/** True for a code the standard still uses. False for one it has replaced, such as "ji", which is "yi" now. */
function isCurrentCode(code: string): boolean {
  return Intl.getCanonicalLocales(code)[0] === code;
}

let codesByName: Map<string, string> | null = null;

/**
 * The two-letter code of a language from its English name, as languageName gives it: "French" gives "fr".
 * "" for a name that is no language's. Our database keeps a film's language by its name, and TMDB's lists are asked by code.
 *
 * A name two codes share goes to the one TMDB files films under: its own codes first, then the codes the standard
 * still uses, and a replaced code only for a name nothing else has. So "Romanian" is "ro" and never "mo".
 */
export function languageCode(name: string): string {
  if (!codesByName) {
    codesByName = new Map([...TMDB_OWN_LANGUAGES].map(([code, own]) => [own, code]));
    const replaced: [string, string][] = [];
    const letters = "abcdefghijklmnopqrstuvwxyz";
    for (const first of letters) {
      for (const second of letters) {
        const code = first + second;
        // The standard list's own name, also for TMDB's own codes: a film saved before they were named here has it.
        const known = standardLanguageName(code);
        if (known === "") continue;
        if (!isCurrentCode(code)) replaced.push([known, code]);
        else if (!codesByName.has(known)) codesByName.set(known, code);
      }
    }
    for (const [known, code] of replaced) if (!codesByName.has(known)) codesByName.set(known, code);
  }
  return codesByName.get(name) ?? "";
}

/** A language code as the standard list names it in English. "" for a code it does not know. */
function standardLanguageName(code: string): string {
  try {
    return languageNames.of(code) ?? "";
  } catch {
    // Intl throws on text that is not shaped like a language code, such as "".
    return "";
  }
}

/**
 * A language code from TMDB as an English name: "fr" gives "French", and "cn" gives "Cantonese".
 * "" for a code that is not a known language.
 */
export function languageName(code: string): string {
  return TMDB_OWN_LANGUAGES.get(code) ?? standardLanguageName(code);
}

/** A film as TMDB describes it, in our own words. */
export type TmdbFilm = {
  tmdbId: number;
  /** True when TMDB marks the film as adult content. */
  adult: boolean;
  title: string;
  year: number;
  /** The day it came out, as year-month-day. */
  releaseDate: string;
  /** Runtime in minutes. 0 when TMDB does not know it. */
  runtime: number;
  /** The first genre TMDB lists. "" when it lists none. */
  genre: string;
  /** Every genre TMDB lists, in its order. */
  genres: string[];
  synopsis: string;
  /** "" when TMDB credits no director. Two directors are joined with "and". */
  director: string;
  /** Every credited director, so each name can open that person's films. */
  directors: CrewMember[];
  posterPath: string | null;
  backdropPath: string | null;
  /** The film's id on Wikidata: "Q34414". "" when TMDB has none, or sends something that is not one. */
  wikidataId: string;
  /** Missing when TMDB sent no average. */
  rating?: TmdbRating;
  details: FilmDetails;
};

/** Checks a TMDB film answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toTmdbFilm(answer: unknown): TmdbFilm {
  const film = filmSchema.parse(answer);
  const directors = film.credits.crew
    .filter((person) => DIRECTOR_JOBS.includes(person.job))
    .map((person) => ({ id: person.id, name: person.name }));
  const composers = crewWith(film.credits.crew, COMPOSER_JOBS);
  const cast = [...(film.credits.cast ?? [])].sort((a, b) => a.order - b.order);
  const originalTitle = film.original_title ?? "";
  const wikidataId = film.external_ids?.wikidata_id ?? "";
  const releases = releasesOf(film.release_dates);
  const premiere = festivalPremiere(releases);
  const earliest = earliestPremiere(releases);

  return {
    tmdbId: film.id,
    adult: film.adult ?? false,
    title: film.title,
    year: Number(film.release_date.slice(0, 4)),
    releaseDate: film.release_date,
    runtime: film.runtime ?? 0,
    genre: film.genres[0]?.name ?? "",
    genres: film.genres.map((genre) => genre.name),
    synopsis: film.overview,
    director: directors.map((person) => person.name).join(" and "),
    directors,
    posterPath: film.poster_path,
    backdropPath: film.backdrop_path,
    wikidataId: isWikidataId(wikidataId) ? wikidataId : "",
    ...(film.vote_average !== undefined &&
      film.vote_count !== undefined && { rating: { average: film.vote_average, votes: film.vote_count } }),
    details: {
      cinematography: crewWith(film.credits.crew, CINEMATOGRAPHY_JOBS),
      editing: crewWith(film.credits.crew, EDITING_JOBS),
      music: composers.length > 0 ? composers : crewWith(film.credits.crew, MUSIC_JOBS),
      writing: crewWith(film.credits.crew, WRITING_JOBS),
      cast: cast.slice(0, FILM_CAST_SHOWN).map(
        (person): CastMember => ({
          id: person.id,
          name: person.name,
          character: person.character ?? "",
          // Left out, not set to undefined, for a person with no photo.
          ...(person.profile_path && { photoPath: person.profile_path }),
        }),
      ),
      countries: (film.production_countries ?? []).map((country) => country.name),
      language: languageName(film.original_language ?? ""),
      originalTitle: originalTitle === film.title ? "" : originalTitle,
      // Left out, not set to undefined, when the film has no festival premiere.
      ...(premiere && { premiere }),
      ...(earliest && { earliestPremiere: earliest }),
    },
  };
}

/**
 * Fetches one film, with its credits, its ids on other sites and its release dates, by its TMDB id. Throws when TMDB
 * does not answer with a film. `giveUpAt` is a moment, as Date.now() counts it, after which it stops trying.
 */
export async function fetchTmdbFilm(tmdbId: number, token: string, giveUpAt?: number): Promise<TmdbFilm> {
  const path = `/movie/${tmdbId}?append_to_response=credits,external_ids,release_dates`;
  return toTmdbFilm(await tmdbGet(path, token, `film ${tmdbId}`, giveUpAt));
}

/** What went wrong when TMDB did not give an answer we can use. */
export class TmdbError extends Error {
  /** The number TMDB answered with. Null when it gave no answer: the network failed, or it took too long. */
  readonly status: number | null;
  /** How long TMDB asked us to wait before the next try, in milliseconds. Null when it did not say. */
  readonly retryAfterMs: number | null;

  constructor(message: string, status: number | null, retryAfterMs: number | null = null, cause?: unknown) {
    super(message, { cause });
    this.name = "TmdbError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** True when TMDB answered that it has no such thing. False when it is down, slow, or refuses us. */
export function isNotOnTmdb(error: unknown): boolean {
  return error instanceof TmdbError && error.status === 404;
}

const ratingSchema = z.object({ vote_average: z.number().min(0).max(TMDB_AVERAGE_MAX), vote_count: z.number().int().min(0) });

/** Checks a TMDB film answer and picks out only the public average. Throws when the answer has none. */
export function toTmdbRating(answer: unknown): TmdbRating {
  const film = ratingSchema.parse(answer);
  return { average: film.vote_average, votes: film.vote_count };
}

/** Fetches only a film's public average, which is a much smaller question than the whole film. Throws when TMDB does not answer with one. */
export async function fetchTmdbRating(tmdbId: number, token: string): Promise<TmdbRating> {
  return toTmdbRating(await tmdbGet(`/movie/${tmdbId}`, token, `the average of film ${tmdbId}`));
}

/**
 * Asks TMDB for one thing and gives back its answer, not yet checked.
 * "what" names the thing in the error: "film 101".
 *
 * A failure that may pass is tried again, at most TMDB_MAX_ATTEMPTS times and never past TMDB_TIMEOUT_MS in all.
 * After that, or when TMDB says no, it throws a TmdbError.
 *
 * `until` is for a caller with less time than that: a moment, as Date.now() counts it, that no try goes past.
 */
export async function tmdbGet(path: string, token: string, what: string, until = Infinity): Promise<unknown> {
  const giveUpAt = Math.min(Date.now() + TMDB_TIMEOUT_MS, until);

  for (let attempt = 1; ; attempt += 1) {
    try {
      const timeLeft = giveUpAt - Date.now();
      if (timeLeft <= 0) throw new TmdbError(`No time was left to ask TMDB for ${what}`, null);
      return await askTmdb(path, token, what, Math.min(TMDB_ATTEMPT_TIMEOUT_MS, timeLeft));
    } catch (error) {
      if (!(error instanceof TmdbError) || !mayPass(error) || attempt >= TMDB_MAX_ATTEMPTS) throw error;

      const wait = error.retryAfterMs ?? TMDB_RETRY_WAIT_MS * 2 ** (attempt - 1);
      if (Date.now() + wait >= giveUpAt) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** True for a failure worth another try: no answer at all, "too many requests" (429), or trouble on TMDB's side (5xx). */
function mayPass({ status }: TmdbError): boolean {
  return status === null || status === 429 || status >= 500;
}

/** One request to TMDB. Throws a TmdbError when there is no answer, or it is a no. */
async function askTmdb(path: string, token: string, what: string, timeoutMs: number): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    // Read here, because the connection can also break halfway through an answer.
    if (response.ok) return await response.json();
  } catch (error) {
    throw new TmdbError(`TMDB did not answer for ${what}`, null, null, error);
  }
  throw new TmdbError(`TMDB answered ${response.status} for ${what}`, response.status, retryAfterMs(response));
}

/** The "Retry-After" header in milliseconds. It holds a number of seconds, or a date. Null when there is none we can read. */
function retryAfterMs(response: Response): number | null {
  const text = response.headers.get("Retry-After");
  if (!text) return null;
  const ms = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - Date.now();
  return Number.isNaN(ms) ? null : Math.max(ms, 0);
}

import { z } from "zod";
import { CREW_FILMS_SHOWN, CREW_UPCOMING_SHOWN } from "@/lib/config";
import { CREW_ROLES, type CrewRole } from "@/lib/films/crew";
import { JOBS_BY_ROLE, tmdbGet } from "./client";

// One person from TMDB and the films they worked on, for the crew screen.
// Server only, like the rest of this folder.

// The parts of TMDB's person answer that we use. Anything else it sends is ignored.
const personSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  movie_credits: z.object({
    // One entry per job, so a person who wrote and directed a film is in here twice for it.
    crew: z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        job: z.string(),
        // "1982-06-25". Empty or missing when TMDB has no date yet.
        release_date: z.string().optional(),
        poster_path: z.string().startsWith("/").nullish(),
      }),
    ),
  }),
});

type PersonCredit = z.infer<typeof personSchema>["movie_credits"]["crew"][number];

/** One film a person worked on. */
export type PersonFilm = {
  tmdbId: number;
  title: string;
  year: number;
  posterPath: string | null;
};

/** One film a person worked on that is not out yet. */
export type UpcomingFilm = {
  tmdbId: number;
  title: string;
  /** The day it comes out, as year-month-day. Null when TMDB has no date yet. */
  releaseDate: string | null;
  posterPath: string | null;
};

/** A person's films in one role. */
export type RoleFilms = {
  /** Newest first, at most CREW_FILMS_SHOWN of them. */
  films: PersonFilm[];
  /** How many there are in all, which can be more than the films kept. */
  total: number;
  /** The films that are not out yet, soonest first, at most CREW_UPCOMING_SHOWN of them. */
  upcoming: UpcomingFilm[];
};

/** A person as TMDB describes them, in our own words. */
export type TmdbPerson = {
  tmdbId: number;
  name: string;
  roles: Record<CrewRole, RoleFilms>;
};

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every released film a person did one role on, newest first, each film once.
 * "today" is a year-month-day date: "2026-01-31". A film with a later date, or with no date, is left out.
 */
export function filmsInRole(credits: PersonCredit[], role: CrewRole, today: string): PersonFilm[] {
  const jobs = JOBS_BY_ROLE[role];
  // Keyed by film id, so a film credited under two of the jobs (screenplay and story) is kept once.
  const released = new Map<number, PersonCredit & { release_date: string }>();
  for (const credit of credits) {
    const date = credit.release_date ?? "";
    if (!jobs.includes(credit.job) || !DATE_SHAPE.test(date) || date > today) continue;
    if (!released.has(credit.id)) released.set(credit.id, { ...credit, release_date: date });
  }

  return [...released.values()]
    .sort((a, b) => b.release_date.localeCompare(a.release_date))
    .map((credit) => ({
      tmdbId: credit.id,
      title: credit.title,
      year: Number(credit.release_date.slice(0, 4)),
      posterPath: credit.poster_path ?? null,
    }));
}

/**
 * Every film a person did one role on that is not out on "today": the dated ones
 * soonest first, then the ones TMDB has no date for. Each film once.
 */
export function upcomingInRole(credits: PersonCredit[], role: CrewRole, today: string): UpcomingFilm[] {
  const jobs = JOBS_BY_ROLE[role];
  const upcoming = new Map<number, UpcomingFilm>();
  for (const credit of credits) {
    const date = credit.release_date ?? "";
    const dated = DATE_SHAPE.test(date);
    if (!jobs.includes(credit.job) || (dated && date <= today) || upcoming.has(credit.id)) continue;
    upcoming.set(credit.id, {
      tmdbId: credit.id,
      title: credit.title,
      releaseDate: dated ? date : null,
      posterPath: credit.poster_path ?? null,
    });
  }

  // "9999" sorts after every real date.
  return [...upcoming.values()].sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"));
}

/** Checks a TMDB person answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toTmdbPerson(answer: unknown, today: string): TmdbPerson {
  const person = personSchema.parse(answer);

  const roles = {} as Record<CrewRole, RoleFilms>;
  for (const role of CREW_ROLES) {
    const films = filmsInRole(person.movie_credits.crew, role, today);
    const upcoming = upcomingInRole(person.movie_credits.crew, role, today).slice(0, CREW_UPCOMING_SHOWN);
    roles[role] = { films: films.slice(0, CREW_FILMS_SHOWN), total: films.length, upcoming };
  }
  return { tmdbId: person.id, name: person.name, roles };
}

/** Fetches one person, with their films, by their TMDB id. Throws when TMDB does not answer with a person. */
export async function fetchTmdbPerson(tmdbId: number, token: string, today: string): Promise<TmdbPerson> {
  const answer = await tmdbGet(`/person/${tmdbId}?append_to_response=movie_credits`, token, `person ${tmdbId}`);
  return toTmdbPerson(answer, today);
}

import { z } from "zod";
import { CREW_FILMS_SHOWN, CREW_UPCOMING_SHOWN, PERSON_BIO_LATIN_SHARE } from "@/lib/config";
import { CREW_ROLES, type CrewRole, type PersonJob } from "@/lib/films/crew";
import { isLatinText } from "@/lib/films/person-facts";
import { JOBS_BY_ROLE, photoPathSchema, tmdbGet } from "./client";

// One person from TMDB, with their photo and the films they worked on and acted in, for the person's screen.
// Server only, like the rest of this folder.

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const daySchema = z.string().regex(DATE_SHAPE).nullish().catch(null);

// The parts of TMDB's person answer that we use. Anything else it sends is ignored.
const personSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  profile_path: photoPathSchema,
  // These four are extras, so a missing one, and one we cannot read, both count as TMDB not saying.
  // The days are "1940-04-25". The biography is the English one, and "" when TMDB has none in English.
  birthday: daySchema,
  deathday: daySchema,
  place_of_birth: z.string().nullish().catch(null),
  biography: z.string().nullish().catch(null),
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
    // One entry per part played, so a person with two parts in a film is in here twice for it.
    cast: z
      .array(
        z.object({
          id: z.number(),
          title: z.string(),
          // Who they play. "Self" and the like when they appear as themselves.
          character: z.string().nullish(),
          release_date: z.string().optional(),
          poster_path: z.string().startsWith("/").nullish(),
          // How many people rated the film on TMDB, which stands for how well known it is.
          vote_count: z.number().optional().catch(undefined),
        }),
      )
      .optional(),
  }),
});

type PersonCredit = z.infer<typeof personSchema>["movie_credits"]["crew"][number];
type ActingCredit = NonNullable<z.infer<typeof personSchema>["movie_credits"]["cast"]>[number];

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
  /** The years of the earliest and the latest of them all, not only of the films kept. Missing when there are none. */
  years?: { first: number; last: number };
  /** The films that are not out yet, soonest first, at most CREW_UPCOMING_SHOWN of them. */
  upcoming: UpcomingFilm[];
};

/** A person as TMDB describes them, in our own words. */
export type TmdbPerson = {
  tmdbId: number;
  name: string;
  /** The path of their photo: "/abc.jpg". Null when TMDB has none. */
  photoPath: string | null;
  /** The days they were born and died, as year-month-day. Null when TMDB does not say. */
  born: string | null;
  died: string | null;
  /** Where they were born, as TMDB writes it: "New York City, New York, USA". "" when it does not say. */
  birthplace: string;
  /** TMDB's biography in English, as plain text. "" when it has none, or the one it has is not in the Latin alphabet. */
  biography: string;
  /** Their films job by job. The films they acted in are the best known first, and every other job's are the newest first. */
  roles: Record<PersonJob, RoleFilms>;
};

/**
 * Every released film a person did one role on, newest first, each film once.
 * "today" is a year-month-day date: "2026-01-31". A film with a later date, or with no date, is left out.
 */
export function filmsInRole(credits: PersonCredit[], role: CrewRole, today: string): PersonFilm[] {
  return releasedIn(credits, JOBS_BY_ROLE[role], today);
}

/** The released films among the credits with one of these jobs, newest first, each film once. */
function releasedIn(credits: PersonCredit[], jobs: string[], today: string): PersonFilm[] {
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
  return upcomingIn(credits, JOBS_BY_ROLE[role], today);
}

/** The films among the credits with one of these jobs that are not out on "today", soonest first, each film once. */
function upcomingIn(credits: PersonCredit[], jobs: string[], today: string): UpcomingFilm[] {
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

// A part that is the person appearing as themselves, as in a documentary: "Self", "Self (archive footage)", "Himself".
const AS_THEMSELVES = /^(self|himself|herself|themselves)\b/i;

/** The parts a person acted, as credits the two functions above can read. Appearing as themselves is not acting. */
function actedIn(cast: ActingCredit[]): (PersonCredit & { votes: number })[] {
  return cast
    .filter((credit) => !AS_THEMSELVES.test((credit.character ?? "").trim()))
    .map((credit) => ({
      id: credit.id,
      title: credit.title,
      job: "Actor",
      release_date: credit.release_date,
      poster_path: credit.poster_path,
      votes: credit.vote_count ?? 0,
    }));
}

/**
 * Every released film a person acted in, each film once, the best known first: the one most people rated on TMDB.
 * Two films as well known as each other are the newer first. "today" is as in filmsInRole.
 */
export function filmsActedIn(cast: ActingCredit[], today: string): PersonFilm[] {
  const credits = actedIn(cast);
  const votes = new Map(credits.map((credit) => [credit.id, credit.votes]));
  // The sort keeps the order of two equal films, and they come newest first.
  return releasedIn(credits, ["Actor"], today).sort((a, b) => (votes.get(b.tmdbId) ?? 0) - (votes.get(a.tmdbId) ?? 0));
}

/** The years of the earliest and the latest of these films. Nothing at all when there are none. */
function yearsOf(films: PersonFilm[]): { years?: { first: number; last: number } } {
  if (films.length === 0) return {};
  const all = films.map((film) => film.year);
  return { years: { first: Math.min(...all), last: Math.max(...all) } };
}

/** Checks a TMDB person answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toTmdbPerson(answer: unknown, today: string): TmdbPerson {
  const person = personSchema.parse(answer);

  const roles = {} as Record<PersonJob, RoleFilms>;
  for (const role of CREW_ROLES) {
    const films = filmsInRole(person.movie_credits.crew, role, today);
    const upcoming = upcomingInRole(person.movie_credits.crew, role, today).slice(0, CREW_UPCOMING_SHOWN);
    roles[role] = { films: films.slice(0, CREW_FILMS_SHOWN), total: films.length, ...yearsOf(films), upcoming };
  }

  const cast = person.movie_credits.cast ?? [];
  const acted = filmsActedIn(cast, today);
  roles.acting = {
    films: acted.slice(0, CREW_FILMS_SHOWN),
    total: acted.length,
    ...yearsOf(acted),
    upcoming: upcomingIn(actedIn(cast), ["Actor"], today).slice(0, CREW_UPCOMING_SHOWN),
  };

  const biography = (person.biography ?? "").trim();
  return {
    tmdbId: person.id,
    name: person.name,
    photoPath: person.profile_path ?? null,
    born: person.birthday ?? null,
    died: person.deathday ?? null,
    birthplace: (person.place_of_birth ?? "").trim(),
    biography: isLatinText(biography, PERSON_BIO_LATIN_SHARE) ? biography : "",
    roles,
  };
}

/** Fetches one person, with their films, by their TMDB id. Throws when TMDB does not answer with a person. */
export async function fetchTmdbPerson(tmdbId: number, token: string, today: string): Promise<TmdbPerson> {
  const answer = await tmdbGet(`/person/${tmdbId}?append_to_response=movie_credits`, token, `person ${tmdbId}`);
  return toTmdbPerson(answer, today);
}

import { cacheLife } from "next/cache";
import { PERSON_BIO_SHOWN_CHARS, TMDB_POSTER_SIZE } from "@/lib/config";
import { idWithoutPage } from "@/lib/saved/model";
import { isLiveSite } from "@/lib/env";
import { tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import { fetchTmdbPerson, type TmdbPerson } from "@/lib/tmdb/person";
import { PERSON_JOBS, pickCrewRole, type PersonJob } from "./crew";
import { getDevFilms } from "./dev";
import { cutBiography, personFacts, type CutBiography } from "./person-facts";
import type { Film } from "./types";

/** One poster on the crew screen. */
export type CrewFilm = {
  tmdbId: number;
  title: string;
  year: number;
  poster?: string;
  /** The id its page opens with: its id in our own catalogue, or "tmdb-" and its TMDB id for any other film. */
  filmId: string;
};

/** One film on the crew screen that is not out yet. */
export type CrewUpcomingFilm = {
  tmdbId: number;
  title: string;
  /** The day it comes out, as year-month-day. Missing when TMDB has no date yet. */
  releaseDate?: string;
  poster?: string;
  /** The id its page opens with. Missing for a film with no date yet, which a film page cannot show. */
  filmId?: string;
};

/** Everything the crew screen shows. */
export type CrewPage = {
  personId: number;
  name: string;
  /** The path of their photo on TMDB: "/abc.jpg". Missing when TMDB has none. */
  photoPath?: string;
  /** The line under their name: when and where they were born, and their films in the job being shown. */
  facts: string;
  /** TMDB's biography, cut for showing its start first. Missing when TMDB has none. */
  biography?: CutBiography;
  /** The job being shown. */
  role: PersonJob;
  /** Every job this person has films in, for the links between jobs. */
  roles: PersonJob[];
  /** Newest first. The films they acted in are the best known first. */
  films: CrewFilm[];
  /** How many films they have in this role, which can be more than the films shown. */
  total: number;
  /** Their films in this role that are not out yet, soonest first. */
  upcoming: CrewUpcomingFilm[];
};

/**
 * A person's films in one job, or null when we cannot show that person:
 * no TMDB token, TMDB failed, or they have no films in any job we know.
 *
 * On the live site every film goes by its TMDB id: the development films, with
 * their made-up reviews, are for laptops and preview links only.
 */
export async function getCrewPage(personId: number, asked: PersonJob | undefined): Promise<CrewPage | null> {
  if (tmdbToken() === "") return null;

  const person = await cachedPerson(personId);
  if (!person) return null;

  return toCrewPage(person, asked, isLiveSite() ? [] : await getDevFilms());
}

/**
 * A person's films in one job, each with the id its page opens with, and the lines about the person.
 * A film in our catalogue goes by its id there, so it has one page. Any other goes by "tmdb-" and its TMDB id,
 * which getFilm in lib/films/source.ts opens.
 */
export function toCrewPage(person: TmdbPerson, asked: PersonJob | undefined, catalogue: Film[]): CrewPage | null {
  const filmCounts = {} as Record<PersonJob, number>;
  for (const one of PERSON_JOBS) filmCounts[one] = person.roles[one].total;

  const role = pickCrewRole(asked, filmCounts);
  if (!role) return null;

  const filmIdOf = (tmdbId: number) => catalogue.find((ours) => ours.tmdbId === tmdbId)?.id ?? idWithoutPage(tmdbId);
  const { films, total, years, upcoming } = person.roles[role];

  return {
    personId: person.tmdbId,
    name: person.name,
    ...(person.photoPath && { photoPath: person.photoPath }),
    facts: personFacts({ born: person.born, died: person.died, birthplace: person.birthplace, role, total, years, shown: films.length }),
    ...(person.biography !== "" && { biography: cutBiography(person.biography, PERSON_BIO_SHOWN_CHARS) }),
    role,
    roles: PERSON_JOBS.filter((one) => filmCounts[one] > 0),
    films: films.map((film) => ({
      tmdbId: film.tmdbId,
      title: film.title,
      year: film.year,
      poster: film.posterPath ? tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) : undefined,
      filmId: filmIdOf(film.tmdbId),
    })),
    total,
    upcoming: upcoming.map((film) => ({
      tmdbId: film.tmdbId,
      title: film.title,
      releaseDate: film.releaseDate ?? undefined,
      poster: film.posterPath ? tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) : undefined,
      // A film page needs a release date, so only a film that has one can be opened.
      ...(film.releaseDate && { filmId: filmIdOf(film.tmdbId) }),
    })),
  };
}

/**
 * One person from TMDB, or null when TMDB failed or has no such person.
 *
 * Kept the same way as the films in lib/films/dev.ts: a good answer for weeks
 * (well inside the six months TMDB allows), a failure only for minutes.
 */
async function cachedPerson(personId: number): Promise<TmdbPerson | null> {
  "use cache";
  try {
    // Today's date decides which films count as released. It is as old as the kept answer, which is fine.
    const today = new Date().toISOString().slice(0, 10);
    const person = await fetchTmdbPerson(personId, tmdbToken(), today);
    cacheLife("weeks");
    return person;
  } catch (error) {
    cacheLife("minutes");
    console.warn(`Could not load person ${personId} from TMDB.`, error);
    return null;
  }
}

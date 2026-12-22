import { cacheLife } from "next/cache";
import { TMDB_POSTER_SIZE } from "@/lib/config";
import { isLiveSite } from "@/lib/env";
import { tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import { fetchTmdbPerson, type TmdbPerson } from "@/lib/tmdb/person";
import { CREW_ROLES, pickCrewRole, type CrewRole } from "./crew";
import { getDevFilms } from "./dev";
import type { Film } from "./types";

/** One poster on the crew screen. */
export type CrewFilm = {
  tmdbId: number;
  title: string;
  year: number;
  poster?: string;
  /** The film's id in our own catalogue. Missing for a film we do not have, which is shown without a link. */
  filmId?: string;
};

/** One film on the crew screen that is not out yet. We have no page for these. */
export type CrewUpcomingFilm = {
  tmdbId: number;
  title: string;
  /** The day it comes out, as year-month-day. Missing when TMDB has no date yet. */
  releaseDate?: string;
  poster?: string;
};

/** Everything the crew screen shows. */
export type CrewPage = {
  personId: number;
  name: string;
  /** The role being shown. */
  role: CrewRole;
  /** Every role this person has films in, for the links between roles. */
  roles: CrewRole[];
  /** Newest first. */
  films: CrewFilm[];
  /** How many films they have in this role, which can be more than the films shown. */
  total: number;
  /** Their films in this role that are not out yet, soonest first. */
  upcoming: CrewUpcomingFilm[];
};

/**
 * A person's films in one role, or null when we cannot show that person:
 * no TMDB token, TMDB failed, or they have no films in any role we know.
 *
 * Like the film pages, this is for laptops and preview links only. The live
 * site has no films yet, so nothing there links to a person.
 */
export async function getCrewPage(personId: number, asked: CrewRole | undefined): Promise<CrewPage | null> {
  if (isLiveSite() || tmdbToken() === "") return null;

  const person = await cachedPerson(personId);
  if (!person) return null;

  return toCrewPage(person, asked, await getDevFilms());
}

/** Lays a person's films over our catalogue, so the films we have can link to their pages. */
export function toCrewPage(person: TmdbPerson, asked: CrewRole | undefined, catalogue: Film[]): CrewPage | null {
  const filmCounts = {} as Record<CrewRole, number>;
  for (const one of CREW_ROLES) filmCounts[one] = person.roles[one].total;

  const role = pickCrewRole(asked, filmCounts);
  if (!role) return null;

  return {
    personId: person.tmdbId,
    name: person.name,
    role,
    roles: CREW_ROLES.filter((one) => filmCounts[one] > 0),
    films: person.roles[role].films.map((film) => ({
      tmdbId: film.tmdbId,
      title: film.title,
      year: film.year,
      poster: film.posterPath ? tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) : undefined,
      filmId: catalogue.find((ours) => ours.tmdbId === film.tmdbId)?.id,
    })),
    total: person.roles[role].total,
    upcoming: person.roles[role].upcoming.map((film) => ({
      tmdbId: film.tmdbId,
      title: film.title,
      releaseDate: film.releaseDate ?? undefined,
      poster: film.posterPath ? tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) : undefined,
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

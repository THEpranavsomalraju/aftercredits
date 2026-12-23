import type { Film } from "@/lib/films/types";
import { filmIdForTmdb, type LogFilm, type MyLog } from "./mine";

// Putting a person's logs next to what we know about their films. A log carries a little of
// its film (see LogFilm). A film we have a page for is known in full, so its own details are
// used where there are any. Everything here is a plain function.

/** The part of a film in our catalogue that a log's row, the taste story and the download use. */
export type CatalogueFilm = Pick<Film, "id" | "tmdbId" | "title" | "year" | "director" | "runtime" | "genre" | "poster" | "accent"> & {
  /** The directors' names one by one, when we have them that way. */
  directorNames?: string[];
};

/** The part of a film the catalogue keeps for these screens. */
export function toCatalogueFilm(film: Film): CatalogueFilm {
  const { id, tmdbId, title, year, director, runtime, genre, poster, accent } = film;
  return {
    id,
    title,
    year,
    director,
    runtime,
    genre,
    accent,
    ...(tmdbId !== undefined && { tmdbId }),
    ...(poster && { poster }),
    ...(film.directors && film.directors.length > 0 && { directorNames: film.directors.map((person) => person.name) }),
  };
}

/** The films we have pages for, ready to be looked up by our id or by TMDB's. */
export type Catalogue = {
  find: (film: Pick<LogFilm, "filmId" | "tmdbId">) => CatalogueFilm | undefined;
  /** True when a film that is not in the catalogue still has a page, at "/films/tmdb-" and its TMDB id. */
  everyFilmHasPage: boolean;
};

export function toCatalogue(films: CatalogueFilm[], everyFilmHasPage: boolean): Catalogue {
  const byId = new Map(films.map((film) => [film.id, film]));
  const byTmdbId = new Map(films.flatMap((film) => (film.tmdbId === undefined ? [] : [[film.tmdbId, film] as const])));
  return {
    find: (film) => byId.get(film.filmId) ?? (film.tmdbId === undefined ? undefined : byTmdbId.get(film.tmdbId)),
    everyFilmHasPage,
  };
}

/** A log's film as a row draws it. Anything we do not know is left out. */
export type ShownFilm = {
  title: string;
  year?: number;
  director?: string;
  poster?: string;
  accent?: string;
  /** The film's page, when it has one. */
  href?: string;
};

/** What to draw for a log's film: the catalogue's details when the film is in it, and the log's own otherwise. */
export function shownFilm(film: LogFilm, catalogue: Catalogue): ShownFilm {
  const known = catalogue.find(film);
  if (known) {
    return {
      title: known.title,
      year: known.year,
      ...(known.director && { director: known.director }),
      ...(known.poster && { poster: known.poster }),
      accent: known.accent,
      href: `/films/${known.id}`,
    };
  }
  const { title, year, director, poster, accent, tmdbId } = film;
  return {
    title,
    ...(year !== undefined && { year }),
    ...(director && { director }),
    ...(poster && { poster }),
    ...(accent && { accent }),
    ...(tmdbId !== undefined && catalogue.everyFilmHasPage && { href: `/films/${filmIdForTmdb(tmdbId)}` }),
  };
}

/** "Lena Okafor, 2019", "2019", "Lena Okafor" or "", from whichever of the two is known. */
export function creditLine(film: Pick<ShownFilm, "director" | "year">): string {
  return [film.director, film.year].filter((part) => part !== undefined && part !== "").join(", ");
}

/**
 * Every id a logged film can go by, for the screens that ask "is this film logged?" by id:
 * its own id, the id a film without a page gets, and its id in the catalogue.
 */
export function loggedFilmIds(logs: MyLog[], catalogue: Catalogue): Set<string> {
  const ids = new Set<string>();
  for (const { film } of logs) {
    ids.add(film.filmId);
    if (film.tmdbId !== undefined) ids.add(filmIdForTmdb(film.tmdbId));
    const known = catalogue.find(film);
    if (known) ids.add(known.id);
  }
  return ids;
}

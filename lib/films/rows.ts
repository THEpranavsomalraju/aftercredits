import { z } from "zod";
import { DEFAULT_ACCENT, TMDB_BACKDROP_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import type { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { idWithoutPage } from "@/lib/saved/model";
import { tmdbImageUrl, type TmdbFilm } from "@/lib/tmdb/client";
import type { FilmFacts } from "@/lib/wikidata/film";
import { CREW_ROLES, type CrewMember, type CrewRole } from "./crew";
import type { CastMember, Film, FilmDetails } from "./types";

// Turns a film from TMDB into the rows of our tables, and those rows back into the film the pages show.
// Everything here is a plain function of what it is given. lib/films/database.ts does the reading and writing.

type FilmRow = typeof films.$inferSelect;
type CreditRow = Omit<typeof peopleCredits.$inferSelect, "filmId">;
type GenreRow = Omit<typeof filmGenres.$inferSelect, "filmId">;

/** Everything our tables hold about one film. The credits and genres are in order of position. */
export type FilmRows = { film: FilmRow; credits: CreditRow[]; genres: GenreRow[] };

/** Everything we fetch about one film before saving it. */
export type FetchedFilm = {
  film: TmdbFilm;
  /** The color taken from the poster. Null when it could not be worked out. */
  accent: string | null;
  /** What Wikidata says. Null when it did not answer, which is not the same as having nothing for the film. */
  facts: FilmFacts | null;
};

/** What the "facts" column holds: the details only some films have, TMDB's public average, and where to look for the fuller awards. */
type FactsColumn = Pick<Film, "wikidataId" | "wikipediaTitle" | "tmdbRating"> &
  Pick<FilmDetails, "aspectRatio" | "colour" | "premiere" | "earliestPremiere" | "awards" | "registryYear"> & {
    /** There when Wikidata or the poster did not answer, so we ask again sooner. See FILM_INCOMPLETE_REFRESH_AFTER_DAYS. */
    incomplete?: true;
    /** When we last set out to refresh the film, if no save has happened since. See FILM_REFRESH_RETRY_AFTER_MINUTES. */
    refreshTriedAt?: string;
    /**
     * There when the film was saved in a hurry for a log (lib/films/quick.ts), so Wikidata and the poster were never
     * asked. Such a film is fetched again the first time somebody opens it, however new its copy is.
     */
    extrasNotAsked?: true;
    /**
     * The cast as people: each with their TMDB id, who they play and the path of their photo. A film saved before
     * cast were people has none, and its cast is then the names in the credits table. See castOf.
     */
    cast?: CastMember[];
    /** The path of each director's photo, by their TMDB id. Only the directors who have one are in it. */
    directorPhotos?: Record<string, string>;
  };

// What a saved cast has to look like to be shown. Anything else is read as a film with no saved cast.
const savedCastSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    character: z.string(),
    photoPath: z.string().startsWith("/").optional(),
  }),
);

/**
 * The columns of a film's row. "kept" is the row as it is now, and a new film has an almost empty one.
 * Where Wikidata or the poster did not answer, what an earlier save found stays.
 */
export function toFilmColumns({ film, accent, facts }: FetchedFilm, kept: Pick<FilmRow, "accentHex" | "facts">) {
  const { language, countries, originalTitle, premiere, earliestPremiere } = film.details;
  const incomplete = facts === null || (film.posterPath !== null && accent === null);
  // The average, the premieres and the Wikidata id are TMDB's, so old ones never stay. What Wikidata said stays only while
  // the film has the same page there: a corrected id means the old facts were another film's.
  const keptFacts = kept.facts as FactsColumn;
  const samePage = keptFacts.wikidataId === film.wikidataId;
  const { aspectRatio, colour, awards, registryYear, wikipediaTitle } = facts ?? (samePage ? keptFacts : {});
  // The people are TMDB's too, so they are written afresh on every save.
  const directorPhotos: Record<string, string> = {};
  for (const { id, photoPath } of film.directors) {
    if (photoPath) directorPhotos[String(id)] = photoPath;
  }

  return {
    title: film.title,
    originalTitle: originalTitle || null,
    year: film.year,
    releaseDate: film.releaseDate,
    runtime: film.runtime || null,
    synopsis: film.synopsis || null,
    language: language || null,
    countries,
    posterPath: film.posterPath,
    backdropPath: film.backdropPath,
    accentHex: film.posterPath === null ? null : (accent ?? kept.accentHex),
    facts: {
      ...(film.wikidataId && { wikidataId: film.wikidataId }),
      ...(wikipediaTitle && { wikipediaTitle }),
      ...(aspectRatio && { aspectRatio }),
      ...(colour && { colour }),
      ...(film.rating && { tmdbRating: film.rating }),
      ...(premiere && { premiere }),
      ...(earliestPremiere && { earliestPremiere }),
      ...(awards && { awards }),
      ...(registryYear !== undefined && { registryYear }),
      ...(film.details.cast.length > 0 && { cast: film.details.cast }),
      ...(Object.keys(directorPhotos).length > 0 && { directorPhotos }),
      ...(incomplete && { incomplete }),
    } satisfies FactsColumn,
  };
}

/**
 * The columns of a new film's row from TMDB's answer alone: no poster color and nothing from Wikidata.
 * It is marked as incomplete and as never asked, so the first person to open the film has it fetched in full.
 */
export function toQuickFilmColumns(film: TmdbFilm) {
  const columns = toFilmColumns({ film, accent: null, facts: null }, { accentHex: null, facts: {} });
  return { ...columns, facts: { ...columns.facts, incomplete: true, extrasNotAsked: true } satisfies FactsColumn };
}

/** Who made a film and who is in it, as rows. */
export function toCreditRows({ directors, details }: TmdbFilm): CreditRow[] {
  const crew: Record<CrewRole, CrewMember[]> = {
    director: directors,
    cinematography: details.cinematography,
    editing: details.editing,
    music: details.music,
    writing: details.writing,
  };
  return [
    ...CREW_ROLES.flatMap((role) =>
      crew[role].map(({ id, name }, position) => ({ role, position, name, tmdbPersonId: id })),
    ),
    // The cast's ids, characters and photos are kept in the film's facts. See toFilmColumns.
    ...details.cast.map(({ name }, position) => ({ role: "cast", position, name, tmdbPersonId: null })),
  ];
}

/** A film's genres as rows, each genre once. */
export function toGenreRows({ genres }: TmdbFilm): GenreRow[] {
  return [...new Set(genres)].map((genre, position) => ({ genre, position }));
}

/** True when a saved film was missing something the last time we asked, because a service did not answer. */
export function isIncomplete(film: FilmRow): boolean {
  return (film.facts as FactsColumn).incomplete === true;
}

/** True when a film was saved in a hurry for a log, and nobody has opened it since. See toQuickFilmColumns. */
export function extrasNotAsked(film: FilmRow): boolean {
  return (film.facts as FactsColumn).extrasNotAsked === true;
}

/**
 * True when a film was saved while we kept only the names of its cast: it has names in the credits table, and no people
 * in its facts. Such a film is fetched again the next time somebody opens it, so its cast get their photos and pages.
 * "hasCastNames" says whether the credits table has any cast for it. A film with no cast at all has nothing to gain.
 */
export function castOnlyNames(film: FilmRow, hasCastNames: boolean): boolean {
  if (!hasCastNames) return false;
  const people = savedCastSchema.safeParse((film.facts as FactsColumn).cast);
  return !people.success || people.data.length === 0;
}

/** When we last set out to refresh a saved film, in milliseconds. Null when the last thing that happened to it was a save. */
export function refreshTriedAt(film: FilmRow): number | null {
  const tried = (film.facts as FactsColumn).refreshTriedAt;
  return tried === undefined ? null : Date.parse(tried);
}

/**
 * What the Everyone score reads from a film's row (lib/scores/saved.ts): TMDB's public average, and the day the film
 * was first shown. That day is the earliest we know of: its release date or a premiere before it. Null when we know
 * of none.
 */
export function scoreFactsOf(film: Pick<FilmRow, "releaseDate" | "facts">): Pick<Film, "tmdbRating"> & { firstShown: string | null } {
  const { tmdbRating, premiere, earliestPremiere } = film.facts as FactsColumn;
  // Days are "YYYY-MM-DD", so the first in order as text is the earliest day.
  const days = [film.releaseDate, premiere?.date, earliestPremiere?.date].filter((day) => day !== null && day !== undefined).sort();
  return { ...(tmdbRating && { tmdbRating }), firstShown: days[0] ?? null };
}

/**
 * A saved film as the pages show it. It goes by the same "tmdb-" id as its address, because the logs and lists in
 * people's browsers already know it by that id. Our tables point at the row's own id instead.
 *
 * The Everyone score is not in the row: it is worked out from the film's ratings (withSavedScore in lib/scores/saved.ts).
 * Here it is 0 from no ratings, which a page shows as TMDB's average or as "Not enough ratings yet".
 */
export function toFilm(tmdbId: number, { film, credits, genres }: FilmRows): Film {
  const { wikidataId, wikipediaTitle, tmdbRating, incomplete, refreshTriedAt, extrasNotAsked, cast, directorPhotos, ...details } =
    film.facts as FactsColumn;
  void incomplete;
  void refreshTriedAt;
  void extrasNotAsked;
  const directors = crewIn(credits, "director").map((person) => {
    const photoPath = directorPhotos?.[String(person.id)];
    return typeof photoPath === "string" && photoPath.startsWith("/") ? { ...person, photoPath } : person;
  });

  return {
    id: idWithoutPage(tmdbId),
    tmdbId,
    ...(wikidataId && { wikidataId }),
    ...(wikipediaTitle && { wikipediaTitle }),
    ...(tmdbRating && { tmdbRating }),
    title: film.title,
    year: film.year ?? 0,
    director: directors.map((person) => person.name).join(" and "),
    directors,
    runtime: film.runtime ?? 0,
    genre: genres[0]?.genre ?? "",
    synopsis: film.synopsis ?? "",
    poster: film.posterPath ? tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) : undefined,
    backdrop: film.backdropPath ? tmdbImageUrl(film.backdropPath, TMDB_BACKDROP_SIZE) : undefined,
    accent: film.accentHex ?? DEFAULT_ACCENT,
    everyoneScore: 0,
    ratingCount: 0,
    details: {
      cinematography: crewIn(credits, "cinematography"),
      editing: crewIn(credits, "editing"),
      music: crewIn(credits, "music"),
      writing: crewIn(credits, "writing"),
      cast: castOf(cast, credits),
      countries: film.countries,
      language: film.language ?? "",
      originalTitle: film.originalTitle ?? "",
      // The facts column only ever holds the ones the film has.
      ...details,
    },
  };
}

/**
 * A saved film's cast, in either of the two shapes a film can be saved in.
 * A film saved since cast became people has them in its facts. An older one has only the names in the credits table:
 * each is then a person with no page, no character and no photo, until the refresh its next opening sets off.
 */
export function castOf(saved: unknown, credits: CreditRow[]): CastMember[] {
  const people = savedCastSchema.safeParse(saved);
  if (people.success && people.data.length > 0) return people.data;
  return credits.filter((credit) => credit.role === "cast").map((credit) => ({ name: credit.name, character: "" }));
}

/** The people credited in one role. Only cast has no TMDB id, so every crew member here has one. */
function crewIn(credits: CreditRow[], role: CrewRole): CrewMember[] {
  return credits.flatMap((credit) =>
    credit.role === role && credit.tmdbPersonId !== null ? [{ id: credit.tmdbPersonId, name: credit.name }] : [],
  );
}

import type { FilmList } from "./model";

// What turns the lists an account holds into the lists a screen shows, as the requests that make it so
// (lib/lists/account.ts sends them). Plain functions of what they are given.

/** One film of a list as PUT /me/lists/:id/films carries it. */
export type FilmToSend = { tmdbId: number; note: string; addedAt: string };

/** The parts of a list PATCH /me/lists/:id can change. Only the ones that differ. */
export type DetailsToSend = { name?: string; description?: string; ranked?: boolean };

export type ListChanges = {
  /** Lists whose id was not there before. Each is made, and then given its films when it has any. */
  made: FilmList[];
  /** The ids that are gone. */
  removed: string[];
  /** Lists that were there before and differ now. `details` and `films` are null when that part is the same. */
  changed: { id: string; details: DetailsToSend | null; films: FilmToSend[] | null }[];
};

/**
 * A list's films as an account takes them, in order. An account knows a film only by its TMDB id, so a film
 * without one is left out (see withoutUnkeepableFilms), and a film named twice is taken once.
 */
export function filmsToSend(list: FilmList): FilmToSend[] {
  const films = new Map<number, FilmToSend>();
  for (const { film, note, addedAt } of list.entries) {
    if (film.tmdbId !== undefined && !films.has(film.tmdbId)) films.set(film.tmdbId, { tmdbId: film.tmdbId, note, addedAt });
  }
  return [...films.values()];
}

/** True when two lists hold the same films in the same order with the same notes. When a film was added is not compared: the account keeps the first moment. */
function sameFilms(before: FilmToSend[], after: FilmToSend[]): boolean {
  return before.length === after.length && before.every((film, at) => film.tmdbId === after[at].tmdbId && film.note === after[at].note);
}

/**
 * The made, changed and removed lists between two sets of lists.
 *
 * Lists are matched by id, whatever its case, because the account writes an id in lower case. Two lists are
 * compared by what the account keeps of them and not by being the same object: the rows the server answers with
 * replace the ones a screen showed, and they must then compare as unchanged. The order of the lists means
 * nothing here, and neither does `updatedAt`, which the server sets.
 */
export function listChangesBetween(before: FilmList[], after: FilmList[]): ListChanges {
  const changes: ListChanges = { made: [], removed: [], changed: [] };
  if (before === after) return changes;

  const was = new Map(before.map((list) => [list.id.toLowerCase(), list]));
  const still = new Set<string>();
  for (const list of after) {
    const id = list.id.toLowerCase();
    if (still.has(id)) continue;
    still.add(id);
    const from = was.get(id);
    if (from === undefined) {
      changes.made.push(list);
      continue;
    }
    if (from === list) continue;

    const details: DetailsToSend = {
      ...(from.name !== list.name && { name: list.name }),
      ...(from.description !== list.description && { description: list.description }),
      ...(from.ranked !== list.ranked && { ranked: list.ranked }),
    };
    const films = filmsToSend(list);
    const change = {
      id: from.id,
      details: Object.keys(details).length === 0 ? null : details,
      films: sameFilms(filmsToSend(from), films) ? null : films,
    };
    if (change.details !== null || change.films !== null) changes.changed.push(change);
  }
  for (const list of before) {
    if (!still.has(list.id.toLowerCase())) changes.removed.push(list.id);
  }
  return changes;
}

export function nothingChanged(changes: ListChanges): boolean {
  return changes.made.length + changes.removed.length + changes.changed.length === 0;
}

/**
 * The lists without the films an account cannot keep: those with no TMDB id, which are only the made-up films of
 * a copy of the site with no TMDB token. `leftOut` is how many films that was. The very same lists come back when
 * there were none.
 */
export function withoutUnkeepableFilms(lists: FilmList[]): { lists: FilmList[]; leftOut: number } {
  let leftOut = 0;
  const kept = lists.map((list) => {
    const entries = list.entries.filter((entry) => entry.film.tmdbId !== undefined);
    if (entries.length === list.entries.length) return list;
    leftOut += list.entries.length - entries.length;
    return { ...list, entries };
  });
  return leftOut === 0 ? { lists, leftOut } : { lists: kept, leftOut };
}

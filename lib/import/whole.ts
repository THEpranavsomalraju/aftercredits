import { IMPORT_ASIDE_MAX, IMPORT_TITLE_MAX_CHARS, IMPORT_UNDO_MAX, LIST_NOTE_MAX_CHARS, SAVED_TITLE_MAX_CHARS } from "@/lib/config";
import { filmKey, type ImportedList, type NamedFilm } from "@/lib/letterboxd/extras";
import {
  createList,
  deleteList,
  findList,
  hasEveryList,
  hasFilm,
  isListFull as isFilmListFull,
  tidyName,
  type FilmList,
  type ListEntry,
} from "@/lib/lists/model";
import { addSaved, hasSaved, idWithoutPage, isListFull, type FilmToSave, type SavedFilm } from "@/lib/saved/model";
import { filmsToMatch, type WholeExport } from "./files";
import type { MatchedFilm } from "./match";
import { filmsToKeep, keepFilms, latestImport, restoreFilms, undoImport, whatTheySaid, type KeptFilm } from "./model";
import { restoredStillHere, takeBackRestored } from "./sources/restore";
import type { AsideFilm, ImportRecord, ImportTrail } from "./trail";

// Keeping a whole export, and taking it back. An export touches four things: the kept
// films, Want to watch, the person's lists, and the import's own trail. Every function
// here takes all four as they are and hands back all four as they should be. Nothing
// reads the clock or makes an id: `now`, the import's id and new list ids are passed in.

/** Everything an import can change. */
export type Everything = {
  kept: KeptFilm[];
  saved: SavedFilm[];
  lists: FilmList[];
  trail: ImportTrail;
};

/** What the person decided on the import screen. */
export type Choice = {
  whole: WholeExport;
  /** One entry per film in filmsToMatch(whole), in that order: the TMDB film, or null for one that was not found. */
  chosen: (MatchedFilm | null)[];
  /** The places in that same order of films the person said to leave out for good. */
  skipped: ReadonlySet<number>;
};

/** What keeping an export did, in numbers. */
export type KeepSummary = {
  films: {
    added: number;
    /** Kept already, and changed to match this export. */
    updated: number;
    /** Kept already and the same in this export. */
    alreadyKept: number;
    noRoom: number;
  };
  want: {
    added: number;
    alreadySaved: number;
    /** Left out of Want to watch because the person has logged the film. */
    alreadyLogged: number;
    noRoom: number;
  };
  lists: {
    added: number;
    /** Brought in by an earlier import, and still there. */
    alreadyHere: number;
    /** Lists that did not fit, because the person has every list they may. */
    noRoom: number;
    /** Films that did not fit in a list that was brought over. */
    filmsNoRoom: number;
  };
  aside: {
    /** Films that were not found and are now set aside to find later. */
    added: number;
    noRoom: number;
  };
};

/** A film TMDB knows, as Want to watch and the lists keep it. We look for no page of our own for it. */
export function toSavedFilm(film: MatchedFilm): FilmToSave {
  return {
    filmId: idWithoutPage(film.tmdbId),
    title: film.title.slice(0, SAVED_TITLE_MAX_CHARS),
    inCatalogue: false,
    tmdbId: film.tmdbId,
    ...(film.year !== undefined && { year: film.year }),
    ...(film.poster && { poster: film.poster }),
  };
}

/** What tells an exported list apart from every other: its own address, or its name when it has none. */
function sourceOf(list: ImportedList): string {
  return (list.url || `name:${tidyName(list.name).toLowerCase()}`).slice(0, 400);
}

const tidyNote = (note: string) => note.trim().slice(0, LIST_NOTE_MAX_CHARS).trim();

/** The name for a brought-over list whose file does not name it. */
export const UNNAMED_LIST = "List from Letterboxd";

/**
 * Keeps a whole export.
 *
 * - Its logged films are merged into the kept films (see keepFilms).
 * - A film saved for later goes into Want to watch, unless it is there already or is a
 *   film the person has logged, here or in this export.
 * - Each list becomes one of the person's lists, with its films in order and their notes,
 *   unless an earlier import brought the same list and it is still there.
 * - A film that was not found, and not skipped, is set aside with where it belongs.
 *
 * Every limit of the three stores holds, and what did not fit is counted. Bringing the
 * same export twice changes nothing.
 */
export function keepWhole(
  before: Everything,
  { whole, chosen, skipped }: Choice,
  importId: string,
  now: string,
  newListId: () => string,
): { after: Everything; summary: KeepSummary } {
  const all = filmsToMatch(whole);
  const placeOf = new Map(all.map((film, index) => [filmKey(film), index]));
  const place = (film: NamedFilm) => placeOf.get(filmKey(film)) ?? -1;

  // Films set aside by this import, by id. One film can be logged, wanted and in lists at once.
  const aside = new Map<string, AsideFilm>();
  const setAside = (film: NamedFilm): AsideFilm => {
    const id = filmKey(film).slice(0, IMPORT_TITLE_MAX_CHARS + 8);
    let one = aside.get(id);
    if (!one) {
      one = { id, importId, title: film.title.slice(0, IMPORT_TITLE_MAX_CHARS), year: film.year, logged: false, wanted: false, lists: [] };
      aside.set(id, one);
    }
    return one;
  };

  // The logged films.
  const films = keepFilms(before.kept, filmsToKeep(whole, chosen), importId, now);
  const said = whatTheySaid(whole);
  whole.films.forEach((film, index) => {
    if (chosen[index] || skipped.has(index)) return;
    Object.assign(setAside(film), { logged: true, ...said[index] });
  });

  // The films saved for later.
  const logged = new Set(films.kept.map((film) => film.tmdbId));
  const want = { added: 0, alreadySaved: 0, alreadyLogged: 0, noRoom: 0 };
  const savedFilmIds: string[] = [];
  const wantedSeen = new Set<number>();
  let saved = before.saved;
  for (const film of whole.wanted) {
    const at = place(film);
    const match = chosen[at];
    if (!match) {
      if (!skipped.has(at)) setAside(film).wanted = true;
      continue;
    }
    // Two rows of the file can turn out to be one TMDB film.
    if (wantedSeen.has(match.tmdbId)) continue;
    wantedSeen.add(match.tmdbId);

    const toSave = toSavedFilm(match);
    if (logged.has(match.tmdbId)) want.alreadyLogged++;
    else if (hasSaved(saved, toSave)) want.alreadySaved++;
    else if (isListFull(saved)) want.noRoom++;
    else {
      saved = addSaved(saved, toSave, now);
      savedFilmIds.push(toSave.filmId);
      want.added++;
    }
  }

  // The lists.
  const listCounts = { added: 0, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 };
  const madeLists: ImportRecord["lists"] = [];
  let lists = before.lists;
  for (const list of whole.lists) {
    const source = sourceOf(list);
    const broughtBefore = [...before.trail.imports.flatMap((record) => record.lists), ...madeLists].some(
      (made) => made.source === source && findList(lists, made.listId),
    );
    if (broughtBefore) {
      listCounts.alreadyHere++;
      continue;
    }
    if (hasEveryList(lists)) {
      listCounts.noRoom++;
      continue;
    }

    const listId = newListId();
    const withList = createList(lists, { id: listId, name: tidyName(list.name) || UNNAMED_LIST, description: list.description }, now);
    const made = findList(withList, listId);
    if (!made) {
      listCounts.noRoom++;
      continue;
    }

    const entries: ListEntry[] = [];
    let waiting = 0;
    list.films.forEach((film, position) => {
      const at = place(film);
      const match = chosen[at];
      if (!match) {
        if (skipped.has(at)) return;
        const one = setAside(film);
        if (!one.lists.some((belongs) => belongs.listId === listId)) one.lists.push({ listId, position, note: tidyNote(film.note) });
        waiting++;
        return;
      }
      const toSave = toSavedFilm(match);
      if (entries.some((entry) => entry.film.tmdbId === match.tmdbId)) return;
      if (isFilmListFull({ ...made, entries })) listCounts.filmsNoRoom++;
      else entries.push({ film: toSave, note: tidyNote(film.note), addedAt: now });
    });
    // A list with nothing found and nothing still to find would be an empty box, so it is not made.
    if (entries.length === 0 && waiting === 0) continue;

    lists = withList.map((one) => (one.id === listId ? { ...made, entries } : one));
    madeLists.push({ listId, source, filmIds: entries.map((entry) => entry.film.filmId) });
    listCounts.added++;
  }

  // The films set aside. One that is waiting already, from an earlier import, stays as it is.
  const waitingAlready = new Set(before.trail.aside.map((film) => film.id));
  const fresh = [...aside.values()]
    // A list that was not made in the end has no one waiting for it.
    .map((film) => ({ ...film, lists: film.lists.filter((belongs) => madeLists.some((made) => made.listId === belongs.listId)) }))
    .filter((film) => (film.logged || film.wanted || film.lists.length > 0) && !waitingAlready.has(film.id));
  const room = Math.max(IMPORT_ASIDE_MAX - before.trail.aside.length, 0);
  const setAsideNow = fresh.slice(0, room);

  const record: ImportRecord = { importId, at: now, savedFilmIds, lists: madeLists, before: films.before };
  const didSomething =
    films.kept !== before.kept || savedFilmIds.length > 0 || madeLists.length > 0 || setAsideNow.length > 0;
  const trail: ImportTrail = didSomething
    ? { aside: [...before.trail.aside, ...setAsideNow], imports: [...before.trail.imports, record].slice(-IMPORT_UNDO_MAX) }
    : before.trail;

  return {
    after: { kept: films.kept, saved, lists, trail },
    summary: {
      films: { added: films.added, updated: films.updated, alreadyKept: films.alreadyKept, noRoom: films.noRoom },
      want,
      lists: listCounts,
      aside: { added: setAsideNow.length, noRoom: fresh.length - setAsideNow.length },
    },
  };
}

/**
 * Takes back exactly what one import did: the films it kept, the updates it made to
 * films kept before, the films it put into Want to watch, the films it put into lists,
 * and the films it set aside. A list it made goes too, unless the person has put films
 * of their own in it, in which case only the import's films leave it. Anything the
 * person saved or added themselves stays.
 */
export function undoWhole(before: Everything, importId: string): Everything {
  const record = before.trail.imports.find((one) => one.importId === importId);
  const kept = restoreFilms(undoImport(before.kept, importId), record?.before ?? []);
  const trail: ImportTrail = {
    aside: before.trail.aside.filter((film) => film.importId !== importId),
    imports: before.trail.imports.filter((one) => one !== record),
  };
  if (!record) return { ...before, kept, trail };

  // What the import added carries the import's own moment. A film the person took off and saved again does not.
  const savedIds = new Set(record.savedFilmIds);
  const saved = before.saved.filter((film) => !(savedIds.has(film.filmId) && film.savedAt === record.at));

  let lists = before.lists;
  for (const made of record.lists) {
    const list = findList(lists, made.listId);
    if (!list) continue;
    const filmIds = new Set(made.filmIds);
    const entries = list.entries.filter((entry) => !(filmIds.has(entry.film.filmId) && entry.addedAt === record.at));
    lists = entries.length === 0 ? deleteList(lists, list.id) : lists.map((one) => (one === list ? { ...list, entries } : one));
  }

  // What a restore of our own download put back.
  const rest = { saved: saved.length === before.saved.length ? before.saved : saved, lists };
  return { kept, ...(record.restored ? takeBackRestored(rest.saved, rest.lists, record.restored) : rest), trail };
}

/**
 * A film that was set aside has been found: `match` is the film it really is. It goes
 * everywhere it was waiting to go, as part of the import that set it aside, so undoing
 * that import still takes it back. `now` is only used when that import can no longer be undone.
 */
export function findAside(before: Everything, asideId: string, match: MatchedFilm, now: string): Everything {
  const film = before.trail.aside.find((one) => one.id === asideId);
  if (!film) return before;
  const record = before.trail.imports.find((one) => one.importId === film.importId);
  const at = record?.at ?? now;
  const toSave = toSavedFilm(match);

  let kept = before.kept;
  if (film.logged) {
    const { rating, review, watchedOn } = film;
    const mine = { ...match, ...(rating !== undefined && { rating }), ...(review && { review }), ...(watchedOn && { watchedOn }) };
    kept = keepFilms(kept, [mine], film.importId, at).kept;
  }

  let saved = before.saved;
  let savedFilmIds = record?.savedFilmIds ?? [];
  const isLogged = kept.some((one) => one.tmdbId === match.tmdbId);
  if (film.wanted && !isLogged && !hasSaved(saved, toSave) && !isListFull(saved)) {
    saved = addSaved(saved, toSave, at);
    savedFilmIds = [...savedFilmIds, toSave.filmId];
  }

  let lists = before.lists;
  let madeLists = record?.lists ?? [];
  for (const belongs of film.lists) {
    const list = findList(lists, belongs.listId);
    if (!list || hasFilm(list, toSave) || isFilmListFull(list)) continue;
    const entries = [...list.entries];
    entries.splice(Math.min(belongs.position, entries.length), 0, { film: toSave, note: belongs.note, addedAt: at });
    lists = lists.map((one) => (one === list ? { ...list, entries } : one));
    madeLists = madeLists.map((made) => (made.listId === list.id ? { ...made, filmIds: [...made.filmIds, toSave.filmId] } : made));
  }

  return {
    kept,
    saved,
    lists,
    trail: {
      aside: before.trail.aside.filter((one) => one !== film),
      imports: before.trail.imports.map((one) => (one === record ? { ...record, savedFilmIds, lists: madeLists } : one)),
    },
  };
}

/** Stops waiting for a film that was set aside. Nothing else changes. */
export function dismissAside(before: Everything, asideId: string): Everything {
  const aside = before.trail.aside.filter((film) => film.id !== asideId);
  return aside.length === before.trail.aside.length ? before : { ...before, trail: { ...before.trail, aside } };
}

/** What an import still has here, in numbers. */
export type ImportCounts = { importId: string; films: number; want: number; lists: number };

/** The most recent import that still has something here to take back, or null. */
export function latestWholeImport({ kept, saved, lists, trail }: Everything): ImportCounts | null {
  for (const record of [...trail.imports].reverse()) {
    const savedIds = new Set(record.savedFilmIds);
    const restored = record.restored ? restoredStillHere(saved, lists, record.restored) : { want: 0, lists: 0 };
    const counts = {
      importId: record.importId,
      films: kept.filter((film) => film.importId === record.importId).length,
      want: saved.filter((film) => savedIds.has(film.filmId) && film.savedAt === record.at).length + restored.want,
      lists: record.lists.filter((made) => findList(lists, made.listId)).length + restored.lists,
    };
    if (counts.films + counts.want + counts.lists > 0) return counts;
  }
  // Films kept before imports left a trail.
  const remembered = new Set(trail.imports.map((record) => record.importId));
  const older = latestImport(kept.filter((film) => !remembered.has(film.importId)));
  return older && { importId: older.importId, films: older.count, want: 0, lists: 0 };
}

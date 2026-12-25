import { IMPORT_UNDO_MAX } from "@/lib/config";
import type { ImportRecord } from "@/lib/import/trail";
import type { Everything, KeepSummary } from "@/lib/import/whole";
import { deleteList, findList, hasEveryList, hasFilm, isListFull as isFilmListFull, type FilmList } from "@/lib/lists/model";
import { hasSaved, isListFull, type SavedFilm } from "@/lib/saved/model";
import type { Extras } from "./types";

// Putting "Want to watch" and a person's lists back from our own download. The logs come back
// as logs, the way any file's do (lib/import/model.ts), each as the log it was.
// Nothing already there is changed or doubled, and the usual limits hold. A film that comes
// back keeps the moment it was first saved, and a list keeps its id, its order and its notes.
// What was put back is written on the import's record (see lib/import/trail.ts), so undoing
// the import takes back exactly that.

/** What a restore put back, as the import's record keeps it. */
export type Restored = NonNullable<ImportRecord["restored"]>;

export type SavedMerge = {
  /** "Want to watch" afterwards. The very same list as before when nothing was added. */
  list: SavedFilm[];
  /** The films this added. */
  added: SavedFilm[];
  /** How many were there already. */
  alreadySaved: number;
  /** How many did not fit, because the list is full. */
  noRoom: number;
};

/** Adds the download's saved films to the ones already saved. A film already there is left as it is. */
export function mergeSaved(current: SavedFilm[], incoming: SavedFilm[]): SavedMerge {
  let list = current;
  const added: SavedFilm[] = [];
  let alreadySaved = 0;
  let noRoom = 0;
  for (const film of incoming) {
    if (hasSaved(list, film)) alreadySaved++;
    else if (isListFull(list)) noRoom++;
    else {
      list = [...list, film];
      added.push(film);
    }
  }
  return { list, added, alreadySaved, noRoom };
}

export type ListsMerge = {
  /** The lists afterwards. The very same lists as before when nothing was added. */
  lists: FilmList[];
  /** What was added: a whole list (`made`), or films put into a list that was already there. */
  added: Restored["lists"];
  /** How many lists were there already. */
  alreadyHere: number;
  /** How many lists did not fit, because the person has every list they may. */
  noRoom: number;
};

/**
 * Adds the download's lists to the ones already there. A list is the same list when it has the
 * same id, which is how the same download brought back twice changes nothing. A list already
 * there keeps its name, its order and its notes, and only gains the films it does not have, at the end.
 */
export function mergeLists(current: FilmList[], incoming: FilmList[]): ListsMerge {
  let lists = current;
  const added: Restored["lists"] = [];
  let alreadyHere = 0;
  let noRoom = 0;

  for (const list of incoming) {
    const mine = findList(lists, list.id);
    if (!mine) {
      if (hasEveryList(lists)) noRoom++;
      else {
        lists = [...lists, list];
        added.push({ listId: list.id, made: true, filmIds: list.entries.map((entry) => entry.film.filmId) });
      }
      continue;
    }

    alreadyHere++;
    let grown = mine;
    const filmIds: string[] = [];
    for (const entry of list.entries) {
      if (hasFilm(grown, entry.film) || isFilmListFull(grown)) continue;
      grown = { ...grown, entries: [...grown.entries, entry] };
      filmIds.push(entry.film.filmId);
    }
    if (grown !== mine) {
      lists = lists.map((one) => (one === mine ? grown : one));
      added.push({ listId: list.id, made: false, filmIds });
    }
  }
  return { lists, added, alreadyHere, noRoom };
}

/**
 * "Want to watch" and the lists without what a restore put back. A film the person took off and
 * saved again themself stays, because it carries a new moment. A list the restore made goes,
 * unless the person has since put films of their own in it, and then only the restored films leave it.
 */
export function takeBackRestored(saved: SavedFilm[], lists: FilmList[], restored: Restored): { saved: SavedFilm[]; lists: FilmList[] } {
  const rest = saved.filter((film) => !restored.saved.some((one) => one.filmId === film.filmId && one.savedAt === film.savedAt));

  let after = lists;
  for (const added of restored.lists) {
    const list = findList(after, added.listId);
    if (!list) continue;
    const entries = list.entries.filter((entry) => !added.filmIds.includes(entry.film.filmId));
    if (added.made && entries.length === 0) after = deleteList(after, list.id);
    else if (entries.length !== list.entries.length) after = after.map((one) => (one === list ? { ...list, entries } : one));
  }
  return { saved: rest.length === saved.length ? saved : rest, lists: after };
}

/**
 * How much of what a restore put back is still here: saved films, the whole lists undo deletes (`lists`), and the
 * whole lists that stay because the person has put films of their own in them (`listsStaying`).
 */
export function restoredStillHere(saved: SavedFilm[], lists: FilmList[], restored: Restored): { want: number; lists: number; listsStaying: number } {
  const made = restored.lists.flatMap((added) => {
    const list = added.made ? findList(lists, added.listId) : undefined;
    return list ? [list.entries.some((entry) => !added.filmIds.includes(entry.film.filmId))] : [];
  });
  const listsStaying = made.filter((hasOwnFilms) => hasOwnFilms).length;
  return {
    want: saved.filter((film) => restored.saved.some((one) => one.filmId === film.filmId && one.savedAt === film.savedAt)).length,
    lists: made.length - listsStaying,
    listsStaying,
  };
}

/**
 * Finishes keeping our own download. `kept` is what keeping its logs gave (keepWhole in
 * lib/import/whole.ts): every log is back as it was by then. On top of that, "Want to watch" and
 * the lists are put back, and that is written on the import's record and counted in the summary,
 * so the screen says it and undo takes it back.
 */
export function finishRestore(
  kept: { after: Everything; summary: KeepSummary },
  download: { extras?: Extras },
  importId: string,
  now: string,
): { after: Everything; summary: KeepSummary } {
  const { after, summary } = kept;

  const saved = mergeSaved(after.saved, download.extras?.wantToWatch ?? []);
  const lists = mergeLists(after.lists, download.extras?.lists ?? []);
  const restored: Restored = {
    saved: saved.added.map((film) => ({ filmId: film.filmId, savedAt: film.savedAt })),
    lists: lists.added,
  };

  let trail = after.trail;
  if (restored.saved.length + restored.lists.length > 0) {
    const record = trail.imports.find((one) => one.importId === importId);
    const imports = record
      ? trail.imports.map((one) => (one === record ? { ...record, restored } : one))
      : [...trail.imports, { importId, at: now, savedFilmIds: [], lists: [], before: [], restored }].slice(-IMPORT_UNDO_MAX);
    trail = { ...trail, imports };
  }

  return {
    after: { logs: after.logs, saved: saved.list, lists: lists.lists, trail },
    summary: {
      ...summary,
      want: {
        ...summary.want,
        added: summary.want.added + saved.added.length,
        alreadySaved: summary.want.alreadySaved + saved.alreadySaved,
        noRoom: summary.want.noRoom + saved.noRoom,
      },
      lists: {
        ...summary.lists,
        added: summary.lists.added + lists.added.filter((added) => added.made).length,
        alreadyHere: summary.lists.alreadyHere + lists.alreadyHere,
        noRoom: summary.lists.noRoom + lists.noRoom,
      },
    },
  };
}

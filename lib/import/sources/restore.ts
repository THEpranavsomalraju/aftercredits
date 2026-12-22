import { findList, hasEveryList, hasFilm, isListFull as isFilmListFull, type FilmList } from "@/lib/lists/model";
import { listsStore, type ListsStore } from "@/lib/lists/store";
import { hasSaved, isListFull, isSameFilm, type FilmRef, type SavedFilm } from "@/lib/saved/model";
import { savedStore, type SavedStore } from "@/lib/saved/store";
import type { Extras } from "./types";

// Putting "Want to watch" and a person's lists back from our own download.
// The merges are plain functions. Nothing already there is changed or doubled, and the usual limits hold.
// Each one also says exactly what it added, so the same import can be taken back.

export type SavedMerge = {
  /** "Want to watch" afterwards. The very same list as before when nothing was added. */
  list: SavedFilm[];
  /** The films this added. */
  added: SavedFilm[];
  /** How many did not fit, because the list is full. */
  noRoom: number;
};

/** Adds the download's saved films to the ones already saved. A film already there is left as it is. */
export function mergeSaved(current: SavedFilm[], incoming: SavedFilm[]): SavedMerge {
  let list = current;
  const added: SavedFilm[] = [];
  let noRoom = 0;
  for (const film of incoming) {
    if (hasSaved(list, film)) continue;
    if (isListFull(list)) noRoom++;
    else {
      list = [...list, film];
      added.push(film);
    }
  }
  return { list, added, noRoom };
}

/** "Want to watch" without the films a merge added. A film the person saved themself, before or since, stays. */
export function takeBackSaved(current: SavedFilm[], added: SavedFilm[]): SavedFilm[] {
  // Told apart by the moment of saving too, so a film removed and saved again by hand is not taken.
  const rest = current.filter((film) => !added.some((one) => one.filmId === film.filmId && one.savedAt === film.savedAt));
  return rest.length === current.length ? current : rest;
}

export type ListsMerge = {
  /** The lists afterwards. The very same lists as before when nothing was added. */
  lists: FilmList[];
  /** The ids of the lists this added whole. */
  addedLists: string[];
  /** The films this added to lists that were already there. */
  addedFilms: { listId: string; film: FilmRef }[];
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
  const addedLists: string[] = [];
  const addedFilms: ListsMerge["addedFilms"] = [];
  let noRoom = 0;

  for (const list of incoming) {
    const mine = findList(lists, list.id);
    if (!mine) {
      if (hasEveryList(lists)) noRoom++;
      else {
        lists = [...lists, list];
        addedLists.push(list.id);
      }
      continue;
    }

    let grown = mine;
    for (const entry of list.entries) {
      if (hasFilm(grown, entry.film) || isFilmListFull(grown)) continue;
      grown = { ...grown, entries: [...grown.entries, entry] };
      addedFilms.push({ listId: list.id, film: { filmId: entry.film.filmId, tmdbId: entry.film.tmdbId } });
    }
    if (grown !== mine) lists = lists.map((one) => (one === mine ? grown : one));
  }
  return { lists, addedLists, addedFilms, noRoom };
}

/** The lists without what a merge added: the whole lists it added, and the films it put into lists already there. */
export function takeBackLists(current: FilmList[], merge: Pick<ListsMerge, "addedLists" | "addedFilms">): FilmList[] {
  if (merge.addedLists.length === 0 && merge.addedFilms.length === 0) return current;
  return current
    .filter((list) => !merge.addedLists.includes(list.id))
    .map((list) => {
      const mine = merge.addedFilms.filter((added) => added.listId === list.id);
      if (mine.length === 0) return list;
      return { ...list, entries: list.entries.filter((entry) => !mine.some((added) => isSameFilm(added.film, entry.film))) };
    });
}

/** What putting the extras back did, kept so it can be said and taken back. */
export type Restored = {
  saved: Pick<SavedMerge, "added" | "noRoom">;
  lists: Pick<ListsMerge, "addedLists" | "addedFilms" | "noRoom">;
};

/** True when a restore added anything at all. */
export function restoredAnything(restored: Restored): boolean {
  return restored.saved.added.length + restored.lists.addedLists.length + restored.lists.addedFilms.length > 0;
}

type Stores = { saved: SavedStore; lists: ListsStore };
const browserStores: Stores = { saved: savedStore, lists: listsStore };

/** Puts a download's "Want to watch" and lists back into this browser's stores. */
export function restoreExtras(extras: Extras, stores: Stores = browserStores): Restored {
  const savedBefore = stores.saved.read();
  const saved = mergeSaved(savedBefore, extras.wantToWatch);
  if (saved.list !== savedBefore) stores.saved.write(saved.list);

  const listsBefore = stores.lists.read();
  const lists = mergeLists(listsBefore, extras.lists);
  if (lists.lists !== listsBefore) stores.lists.write(lists.lists);

  return {
    saved: { added: saved.added, noRoom: saved.noRoom },
    lists: { addedLists: lists.addedLists, addedFilms: lists.addedFilms, noRoom: lists.noRoom },
  };
}

/** Takes back what restoreExtras added, and nothing else. */
export function undoRestore(restored: Restored, stores: Stores = browserStores): void {
  const savedBefore = stores.saved.read();
  const saved = takeBackSaved(savedBefore, restored.saved.added);
  if (saved !== savedBefore) stores.saved.write(saved);

  const listsBefore = stores.lists.read();
  const lists = takeBackLists(listsBefore, restored.lists);
  if (lists !== listsBefore) stores.lists.write(lists);
}

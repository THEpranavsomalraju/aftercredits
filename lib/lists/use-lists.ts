"use client";

import { useSyncExternalStore } from "react";
import { isSameFilm, type FilmRef, type FilmToSave } from "@/lib/saved/model";
import { useInBrowser } from "@/lib/saved/use-saved";
import {
  addFilm,
  createList,
  deleteList,
  describeList,
  findList,
  moveFilm,
  moveFilmDown,
  moveFilmUp,
  removeFilm,
  renameList,
  setNote,
  setRanked,
  type FilmList,
} from "./model";
import { cannotKeepFilms } from "./account";
import { listsStore, NO_LISTS, type MyListsStore } from "./store";

/** What the "Edit list" window changes in one go. */
export type ListDetails = { name: string; description: string; ranked: boolean };

/** A person's own lists, kept in step across every component and every tab. */
export function useLists(store: MyListsStore = listsStore) {
  const lists = useSyncExternalStore(store.subscribe, store.read, () => NO_LISTS);
  const status = useSyncExternalStore(store.subscribe, store.status, () => "loading" as const);
  const keptIn = useSyncExternalStore(store.subscribe, store.keptIn, () => null);
  const notSaved = useSyncExternalStore(store.subscribe, store.notSaved, () => null);
  const ready = useInBrowser() && status === "ready";

  /** True when the film can go in a list. An account knows a film only by its TMDB id, and says so when it has none. */
  function canKeep(film: FilmToSave): boolean {
    if (store.keptIn() !== "account" || film.tmdbId !== undefined) return true;
    store.refuse(cannotKeepFilms(1));
    return false;
  }

  /** Runs one of the model's functions on the lists as they are now, and keeps the result if anything changed. */
  function change(apply: (lists: FilmList[], now: string) => FilmList[], evenIfSame = false): FilmList[] {
    const before = store.read();
    const after = apply(before, new Date().toISOString());
    if (evenIfSame || after !== before) store.write(after);
    return after;
  }

  return {
    lists,
    /** False until the lists have been read: from the account, where it keeps them. */
    ready,
    /** True when the server could not say what lists the person has. None is shown then, and `retry` asks again. */
    failed: status === "failed",
    retry: store.retry,
    /** Where the lists are kept: the person's account, or this browser. Null until that is known. */
    keptIn,
    /** Why the last change was taken back, in words for the person. Null when it was not. */
    notSaved,
    /**
     * Makes a list, with `film` as its first film when one is given.
     * Returns the new list's id, or null when no list was made.
     */
    create(details: Pick<ListDetails, "name"> & Partial<ListDetails>, film?: FilmToSave): string | null {
      if (film && !canKeep(film)) return null;
      const id = crypto.randomUUID();
      const after = change((all, now) => {
        const made = createList(all, { id, ...details }, now);
        return film ? addFilm(made, id, film, now) : made;
      });
      return findList(after, id) ? id : null;
    },
    /** Changes a list's name, description and ranking together. */
    edit(listId: string, details: ListDetails): void {
      change((all, now) => {
        const renamed = renameList(all, listId, details.name, now);
        const described = describeList(renamed, listId, details.description, now);
        return setRanked(described, listId, details.ranked, now);
      });
    },
    /**
     * Keeps a whole list from the list window in one write: the list is made when it is not there yet, then given
     * these details and exactly these films. A film already in it keeps its place and its note, and a new one goes
     * at the end. Resolves once that has its answer, with whether all of it was kept and the list as it is kept now:
     * undefined when it could not be made, and without the films an account did not take.
     */
    async put(listId: string, details: ListDetails, films: FilmToSave[]): Promise<{ kept: boolean; list: FilmList | undefined }> {
      const keepable = films.filter(canKeep);
      const after = change((all, now) => {
        const made = findList(all, listId) ? all : createList(all, { id: listId, ...details }, now);
        const list = findList(made, listId);
        if (!list) return all;
        const renamed = renameList(made, listId, details.name, now);
        const described = describeList(renamed, listId, details.description, now);
        const ranked = setRanked(described, listId, details.ranked, now);
        const gone = list.entries.filter((entry) => !keepable.some((film) => isSameFilm(entry.film, film)));
        const without = gone.reduce((lists, entry) => removeFilm(lists, listId, entry.film, now), ranked);
        return keepable.reduce((lists, film) => addFilm(lists, listId, film, now), without);
        // Written even when nothing changed: a save of the list as it is already kept is a save that was kept, and
        // the reason an earlier one was not must not stay on screen.
      }, true);
      const kept = findList(after, listId) !== undefined && (await store.kept());
      return { kept, list: findList(store.read(), listId) };
    },
    remove: (listId: string) => void change((all) => deleteList(all, listId)),
    addFilm: (listId: string, film: FilmToSave) => void (canKeep(film) && change((all, now) => addFilm(all, listId, film, now))),
    removeFilm: (listId: string, film: FilmRef) => void change((all, now) => removeFilm(all, listId, film, now)),
    /** Moves a film to a position, counting from 0. */
    moveFilm: (listId: string, film: FilmRef, position: number) =>
      void change((all, now) => moveFilm(all, listId, film, position, now)),
    moveFilmUp: (listId: string, film: FilmRef) => void change((all, now) => moveFilmUp(all, listId, film, now)),
    moveFilmDown: (listId: string, film: FilmRef) => void change((all, now) => moveFilmDown(all, listId, film, now)),
    setNote: (listId: string, film: FilmRef, note: string) =>
      void change((all, now) => setNote(all, listId, film, note, now)),
  };
}

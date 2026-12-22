"use client";

import { useSyncExternalStore } from "react";
import type { FilmRef, FilmToSave } from "@/lib/saved/model";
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
import { listsStore, NO_LISTS, type ListsStore } from "./store";

/** What the "Edit list" window changes in one go. */
export type ListDetails = { name: string; description: string; ranked: boolean };

/** A person's own lists, kept in step across every component and every tab. */
export function useLists(store: ListsStore = listsStore) {
  const lists = useSyncExternalStore(store.subscribe, store.read, () => NO_LISTS);
  const ready = useInBrowser();

  /** Runs one of the model's functions on the lists as they are now, and keeps the result if anything changed. */
  function change(apply: (lists: FilmList[], now: string) => FilmList[]): FilmList[] {
    const before = store.read();
    const after = apply(before, new Date().toISOString());
    if (after !== before) store.write(after);
    return after;
  }

  return {
    lists,
    /** False until the lists have been read. */
    ready,
    /**
     * Makes a list, with `film` as its first film when one is given.
     * Returns the new list's id, or null when no list was made.
     */
    create(details: Pick<ListDetails, "name"> & Partial<ListDetails>, film?: FilmToSave): string | null {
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
    remove: (listId: string) => void change((all) => deleteList(all, listId)),
    addFilm: (listId: string, film: FilmToSave) => void change((all, now) => addFilm(all, listId, film, now)),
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

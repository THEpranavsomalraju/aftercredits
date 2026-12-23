"use client";

import { useSyncExternalStore } from "react";
import type { FilmRef, FilmToSave } from "@/lib/saved/model";
import { useInBrowser } from "@/lib/saved/use-saved";
import { addFavourite, moveFavourite, removeFavourite } from "./model";
import { favouritesStore, NO_FAVOURITES, type FavouritesStore } from "./store";

/** A person's favourites, kept in step across every component and every tab. */
export function useFavourites(store: FavouritesStore = favouritesStore) {
  const films = useSyncExternalStore(store.subscribe, store.read, () => NO_FAVOURITES);
  const ready = useInBrowser();

  /** Runs one of the model's functions on the films as they are now, and keeps the result if anything changed. */
  function change(apply: (films: FilmToSave[]) => FilmToSave[]): void {
    const before = store.read();
    const after = apply(before);
    if (after !== before) store.write(after);
  }

  return {
    films,
    /** False until the favourites have been read. */
    ready,
    add: (film: FilmToSave) => change((all) => addFavourite(all, film)),
    remove: (film: FilmRef) => change((all) => removeFavourite(all, film)),
    /** Moves a film to a position, counting from 0. */
    move: (film: FilmRef, position: number) => change((all) => moveFavourite(all, film, position)),
  };
}

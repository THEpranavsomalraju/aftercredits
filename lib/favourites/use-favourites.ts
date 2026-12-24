"use client";

import { useSyncExternalStore } from "react";
import type { FilmRef } from "@/lib/saved/model";
import {
  addFavourite,
  hasEveryFavourite,
  isFavourite,
  moveFavourite,
  moveFavouriteBy,
  removeFavourite,
  type Favourite,
} from "./model";
import { favouritesStore, NO_FAVOURITES, type FavouritesStore } from "./store";

/** A person's favourites, kept in step across every component and every tab. */
export function useFavourites(store: FavouritesStore = favouritesStore) {
  const favourites = useSyncExternalStore(store.subscribe, store.read, () => NO_FAVOURITES);
  // Not until they have been read: from the person's account, or from this browser once it is known who is signed in.
  const ready = useSyncExternalStore(store.subscribe, store.isReady, () => false);

  /** Runs one of the model's functions on the favourites as they are now, and keeps the result if anything changed. */
  function change(apply: (favourites: Favourite[]) => Favourite[]) {
    const run = () => {
      const before = store.read();
      const after = apply(before);
      if (after !== before) store.write(after);
    };
    // A press made before the favourites have been read waits for them, and is then made on what was read: the
    // account takes a moment to answer, and a press in that moment is not lost. When they cannot be read, nothing is written.
    if (store.isReady()) run();
    else void store.ready().then(run, () => {});
  }

  return {
    favourites,
    /** False until the favourites have been read. */
    ready,
    isFavourite: (film: FilmRef) => isFavourite(favourites, film),
    isFull: hasEveryFavourite(favourites),
    add: (film: Favourite) => change((all) => addFavourite(all, film)),
    remove: (film: FilmRef) => change((all) => removeFavourite(all, film)),
    /** Moves a film to a position, counting from 0. */
    move: (film: FilmRef, position: number) => change((all) => moveFavourite(all, film, position)),
    /** Moves a film one place earlier (-1) or later (1). */
    moveBy: (film: FilmRef, places: -1 | 1) => change((all) => moveFavouriteBy(all, film, places)),
  };
}

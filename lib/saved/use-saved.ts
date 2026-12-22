"use client";

import { useSyncExternalStore } from "react";
import { addSaved, hasSaved, isListFull, localDay, removeSaved, type FilmToSave, type SavedFilm } from "./model";
import { NOTHING_SAVED, savedStore, type SavedStore } from "./store";

// Nothing to listen to: these two values only differ between the server and the browser.
const never = () => () => {};

/**
 * True once the page is running in the browser. On the server, and for the
 * first moment in the browser, what the browser keeps is not known yet. A screen should then
 * show neither "saved" nor "not saved", so nothing flashes the wrong way.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

/** The "Want to watch" list, kept in step across every component and every tab. */
export function useSavedFilms(store: SavedStore = savedStore) {
  const films = useSyncExternalStore(store.subscribe, store.read, () => NOTHING_SAVED);
  const ready = useInBrowser();

  return {
    films,
    /** False until the list has been read. */
    ready,
    isSaved: (film: Pick<SavedFilm, "filmId" | "tmdbId">) => hasSaved(films, film),
    isFull: isListFull(films),
    save: (film: FilmToSave) => store.write(addSaved(store.read(), film, new Date().toISOString())),
    remove: (film: Pick<SavedFilm, "filmId" | "tmdbId">) => store.write(removeSaved(store.read(), film)),
  };
}

/** Today on the person's own calendar, as year-month-day, or null until the page is running in the browser. */
export function useToday(): string | null {
  return useSyncExternalStore(
    never,
    () => localDay(new Date()),
    () => null,
  );
}

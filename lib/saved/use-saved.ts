"use client";

import { useSyncExternalStore } from "react";
import { CANNOT_SAVE } from "./account";
import { addSaved, hasSaved, isListFull, localDay, removeSaved, type FilmToSave, type SavedFilm } from "./model";
import { NOTHING_SAVED, savedStore, type SavedStore } from "./store";

/** The list could not be read, so nothing can be saved to it or taken off it. */
const NOT_LOADED = "Want to watch didn’t load, so this wasn’t saved. Try again.";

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
  const ready = useSyncExternalStore(store.subscribe, store.isReady, () => false);
  const status = useSyncExternalStore(store.subscribe, store.status, () => "loading" as const);

  /**
   * Changes the list once it has been read: `apply` gets it as it is and gives it as it should be, or a reason
   * not to change it. Resolves with null once the change is kept, or with the reason once it is known not to be.
   */
  async function change(apply: (list: SavedFilm[]) => SavedFilm[] | string): Promise<string | null> {
    // A press is a reason to ask once more.
    if (store.status() === "failed") store.retry();
    try {
      await store.ready();
    } catch {
      return NOT_LOADED;
    }
    const next = apply(store.read());
    if (typeof next === "string") return next;
    if (next === store.read()) return null;
    store.write(next);
    const outcome = await store.outcome();
    return outcome.kept ? null : outcome.reason;
  }

  return {
    films,
    /** False until the list has been read: from this browser, or from the person's account. */
    ready,
    /** True when the server could not say what the person saved. Nothing is shown then, and `retry` asks again. */
    failed: status === "failed",
    retry: store.retry,
    isSaved: (film: Pick<SavedFilm, "filmId" | "tmdbId">) => hasSaved(films, film),
    isFull: isListFull(films),
    /**
     * Saves a film. It shows as saved at once. Resolves with null once it is kept. When it is not, it is taken
     * back off the screen and this resolves with the reason, in words for the person.
     */
    save: (film: FilmToSave): Promise<string | null> =>
      change((list) => {
        // The account knows a film only by its TMDB id, so one without is never shown as saved.
        if (store.keptIn() === "account" && film.tmdbId === undefined) return CANNOT_SAVE;
        return addSaved(list, film, new Date().toISOString());
      }),
    /** Takes a film off. Resolves as `save` does: when it was not taken off, it is back on the screen. */
    remove: (film: Pick<SavedFilm, "filmId" | "tmdbId">): Promise<string | null> => change((list) => removeSaved(list, film)),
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

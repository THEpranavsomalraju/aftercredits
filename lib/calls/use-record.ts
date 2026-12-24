"use client";

import { useSyncExternalStore } from "react";
import type { FilmRef, LogFilm } from "@/lib/logs/mine";
import { NO_ENTRIES, placeCall, takeBackCall, type Entry, type FrozenGuess } from "./model";
import { recordStore, type RecordStore } from "./store";

/** A person's record, kept in step across every component and every tab. */
export function useRecord(store: RecordStore = recordStore) {
  const entries = useSyncExternalStore(store.subscribe, store.read, () => NO_ENTRIES);
  // Not until it has been read: from the person's account, or from this browser once it is known who is signed in.
  const ready = useSyncExternalStore(store.subscribe, store.isReady, () => false);

  /** Runs one of the model's functions on the record as it is now, and keeps the result if anything changed. */
  function change(apply: (entries: Entry[]) => Entry[]) {
    const before = store.read();
    const after = apply(before);
    if (after !== before) store.write(after);
  }

  return {
    entries,
    /** False until the record has been read. */
    ready,
    /** Makes or changes the call on a film. `site` is the site's guess right now, frozen if this is a new call. */
    call: (film: LogFilm, mine: number, site: FrozenGuess | null) =>
      change((entries) => placeCall(entries, film, mine, site, new Date().toISOString())),
    takeBack: (film: FilmRef) => change((entries) => takeBackCall(entries, film)),
  };
}

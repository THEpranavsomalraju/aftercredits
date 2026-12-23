"use client";

import { useSyncExternalStore } from "react";
import type { FilmRef, LogFilm } from "@/lib/logs/mine";
import { useInBrowser } from "@/lib/saved/use-saved";
import { NO_CALLS, placeCall, takeBackCall, type Call, type FrozenGuess } from "./model";
import { callStore, type CallStore } from "./store";

/** A person's calls, kept in step across every component and every tab. */
export function useCalls(store: CallStore = callStore) {
  const calls = useSyncExternalStore(store.subscribe, store.read, () => NO_CALLS);
  const ready = useInBrowser();

  /** Runs one of the model's functions on the calls as they are now, and keeps the result if anything changed. */
  function change(apply: (calls: Call[]) => Call[]) {
    const before = store.read();
    const after = apply(before);
    if (after !== before) store.write(after);
  }

  return {
    calls,
    /** False until the calls have been read. */
    ready,
    /** Makes or changes the call on a film. `site` is the site's guess right now, frozen if this is a new call. */
    call: (film: LogFilm, mine: number, site: FrozenGuess | null) =>
      change((calls) => placeCall(calls, film, mine, site, new Date().toISOString())),
    takeBack: (film: FilmRef) => change((calls) => takeBackCall(calls, film)),
  };
}

"use client";

import { useSyncExternalStore } from "react";
import { useInBrowser } from "@/lib/saved/use-saved";
import { keepFilms, latestImport, undoImport, type FilmToKeep, type KeepResult } from "./model";
import { importStore, NOTHING_KEPT, type ImportStore } from "./store";

/** The films kept from imports, in step across every component and every tab. */
export function useImportedFilms(store: ImportStore = importStore) {
  const kept = useSyncExternalStore(store.subscribe, store.read, () => NOTHING_KEPT);
  const ready = useInBrowser();

  return {
    kept,
    /** False until the kept films have been read. */
    ready,
    /** The most recent import that still has films kept, or null. */
    latest: latestImport(kept),
    /** Keeps an import's films under `importId`, and says how many were new. */
    keep(films: FilmToKeep[], importId: string): KeepResult {
      const before = store.read();
      const result = keepFilms(before, films, importId, new Date().toISOString());
      if (result.kept !== before) store.write(result.kept);
      return result;
    },
    /** Takes back everything one import added. */
    undo(importId: string): void {
      const before = store.read();
      const after = undoImport(before, importId);
      if (after !== before) store.write(after);
    },
  };
}

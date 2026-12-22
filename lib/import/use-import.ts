"use client";

import { useSyncExternalStore } from "react";
import { listsStore, NO_LISTS, type ListsStore } from "@/lib/lists/store";
import { NOTHING_SAVED, savedStore, type SavedStore } from "@/lib/saved/store";
import { useInBrowser } from "@/lib/saved/use-saved";
import type { MatchedFilm } from "./match";
import { finishRestore } from "./sources/restore";
import type { Extras, SourceFilm } from "./sources/types";
import { importStore, NO_TRAIL, NOTHING_KEPT, trailStore, type ImportStore, type TrailStore } from "./store";
import { dismissAside, findAside, keepWhole, latestWholeImport, undoWhole, type Choice, type Everything, type KeepSummary } from "./whole";

/** The four stores an import can change. */
export type ImportStores = { kept: ImportStore; saved: SavedStore; lists: ListsStore; trail: TrailStore };

const STORES: ImportStores = { kept: importStore, saved: savedStore, lists: listsStore, trail: trailStore };

/** Everything as the stores hold it now. */
function readAll(stores: ImportStores): Everything {
  return { kept: stores.kept.read(), saved: stores.saved.read(), lists: stores.lists.read(), trail: stores.trail.read() };
}

/** Writes the parts that changed, and only those. */
function writeChanges(stores: ImportStores, before: Everything, after: Everything): void {
  if (after.kept !== before.kept) stores.kept.write(after.kept);
  if (after.saved !== before.saved) stores.saved.write(after.saved);
  if (after.lists !== before.lists) stores.lists.write(after.lists);
  if (after.trail !== before.trail) stores.trail.write(after.trail);
}

/** What imports have brought, in step across every component and every tab, and the ways to change it. */
export function useImportedFilms(stores: ImportStores = STORES) {
  const kept = useSyncExternalStore(stores.kept.subscribe, stores.kept.read, () => NOTHING_KEPT);
  const saved = useSyncExternalStore(stores.saved.subscribe, stores.saved.read, () => NOTHING_SAVED);
  const lists = useSyncExternalStore(stores.lists.subscribe, stores.lists.read, () => NO_LISTS);
  const trail = useSyncExternalStore(stores.trail.subscribe, stores.trail.read, () => NO_TRAIL);
  const ready = useInBrowser();

  function change(apply: (before: Everything) => Everything): void {
    const before = readAll(stores);
    writeChanges(stores, before, apply(before));
  }

  return {
    kept,
    /** The films an import could not find, set aside to be found later. */
    aside: trail.aside,
    /** False until the stores have been read. */
    ready,
    /** The most recent import that still has something here, or null. */
    latest: latestWholeImport({ kept, saved, lists, trail }),
    /**
     * Keeps a whole export under `importId`, and says what that did. `download` is given when the
     * file is our own download: its films carry their log details, and it may hold Want to watch and lists.
     */
    keep(choice: Choice, importId: string, download?: { films: SourceFilm[]; extras?: Extras }): KeepSummary {
      const before = readAll(stores);
      const now = new Date().toISOString();
      const kept = keepWhole(before, choice, importId, now, () => crypto.randomUUID());
      const { after, summary } = download ? finishRestore(kept, { ...download, chosen: choice.chosen }, importId, now) : kept;
      writeChanges(stores, before, after);
      return summary;
    },
    /** Takes back everything one import did. */
    undo: (importId: string) => change((before) => undoWhole(before, importId)),
    /** A film that was set aside is `film`. It goes where it was waiting to go. */
    find: (asideId: string, film: MatchedFilm) => change((before) => findAside(before, asideId, film, new Date().toISOString())),
    /** Stops waiting for a film that was set aside. */
    dismiss: (asideId: string) => change((before) => dismissAside(before, asideId)),
  };
}

"use client";

import { useSyncExternalStore } from "react";
import { listsStore, NO_LISTS, type ListsStore } from "@/lib/lists/store";
import { NOTHING_SAVED, savedStore, type SavedStore } from "@/lib/saved/store";
import { useInBrowser } from "@/lib/saved/use-saved";
import type { MatchedFilm } from "./match";
import { NO_LOGS } from "@/lib/logs/mine";
import { logStore, type LogStore } from "@/lib/logs/store";
import { finishRestore } from "./sources/restore";
import type { Extras } from "./sources/types";
import { NO_TRAIL, trailStore, type TrailStore } from "./store";
import { dismissAside, findAside, keepWhole, latestWholeImport, undoWhole, type Choice, type Everything, type KeepSummary } from "./whole";

/** The four stores an import can change. */
export type ImportStores = { logs: LogStore; saved: SavedStore; lists: ListsStore; trail: TrailStore };

const STORES: ImportStores = { logs: logStore, saved: savedStore, lists: listsStore, trail: trailStore };

/** Everything as the stores hold it now. */
function readAll(stores: ImportStores): Everything {
  return { logs: stores.logs.read(), saved: stores.saved.read(), lists: stores.lists.read(), trail: stores.trail.read() };
}

/** Writes the parts that changed, and only those. */
function writeChanges(stores: ImportStores, before: Everything, after: Everything): void {
  if (after.logs !== before.logs) stores.logs.write(after.logs);
  if (after.saved !== before.saved) stores.saved.write(after.saved);
  if (after.lists !== before.lists) stores.lists.write(after.lists);
  if (after.trail !== before.trail) stores.trail.write(after.trail);
}

/** What an import can change, in step across every component and every tab, and the ways an import changes it. */
export function useImport(stores: ImportStores = STORES) {
  const logs = useSyncExternalStore(stores.logs.subscribe, stores.logs.read, () => NO_LOGS);
  const logsRead = useSyncExternalStore(stores.logs.subscribe, stores.logs.isReady, () => false);
  const logsKeptIn = useSyncExternalStore(stores.logs.subscribe, stores.logs.keptIn, () => null);
  const saved = useSyncExternalStore(stores.saved.subscribe, stores.saved.read, () => NOTHING_SAVED);
  const lists = useSyncExternalStore(stores.lists.subscribe, stores.lists.read, () => NO_LISTS);
  const trail = useSyncExternalStore(stores.trail.subscribe, stores.trail.read, () => NO_TRAIL);
  const ready = useInBrowser() && logsRead;

  function change(apply: (before: Everything) => Everything): void {
    const before = readAll(stores);
    writeChanges(stores, before, apply(before));
  }

  return {
    /** The films an import could not find, set aside to be found later. */
    aside: trail.aside,
    /** False until the stores have been read. */
    ready,
    /** The most recent import that still has something here, or null. */
    latest: latestWholeImport({ logs, saved, lists, trail }),
    /**
     * Keeps a whole export under `importId`, and says what that did. Call it only once `ready` is true.
     * `download` is given when the file is our own download, which may hold Want to watch and lists.
     */
    keep(choice: Choice, importId: string, download?: { extras?: Extras }): KeepSummary {
      const before = readAll(stores);
      const now = new Date().toISOString();
      const kept = keepWhole(before, choice, importId, now, () => crypto.randomUUID());
      const { after, summary } = download ? finishRestore(kept, download, importId, now) : kept;
      writeChanges(stores, before, after);
      return summary;
    },
    /** Resolves once what the last change did to the log is kept: true when it is really in the account or on this device. */
    logsKept: () => stores.logs.kept(),
    /** The same, with how many logs the account did not take and whether importing again might add them. */
    logsOutcome: () => stores.logs.outcome(),
    /** Where the log is kept: the person's account, or this browser. */
    logsKeptIn,
    /** Takes back everything one import did. */
    undo: (importId: string) => change((before) => undoWhole(before, importId)),
    /** A film that was set aside is `film`. It goes where it was waiting to go. */
    find: (asideId: string, film: MatchedFilm) => change((before) => findAside(before, asideId, film, new Date().toISOString(), () => crypto.randomUUID())),
    /** Stops waiting for a film that was set aside. */
    dismiss: (asideId: string) => change((before) => dismissAside(before, asideId)),
  };
}

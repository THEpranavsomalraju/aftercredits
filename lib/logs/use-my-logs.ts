"use client";

import { useSyncExternalStore } from "react";
import { NO_LOGS, type MyLog } from "./mine";
import { logStore, type LogStore } from "./store";

/**
 * The person's own logs, kept in step across every component and every tab.
 *
 * `standIn` is the made-up log a laptop or a preview link shows (see lib/logs/source.ts).
 * It is shown only while the person has no log of their own. The two are never mixed:
 * the first log of their own replaces every stand-in at once.
 */
export function useMyLogs(standIn: MyLog[] = NO_LOGS, store: LogStore = logStore) {
  const own = useSyncExternalStore(store.subscribe, store.read, () => NO_LOGS);
  const ready = useSyncExternalStore(store.subscribe, store.isReady, () => false);
  const status = useSyncExternalStore(store.subscribe, store.status, () => "loading" as const);
  const keptIn = useSyncExternalStore(store.subscribe, store.keptIn, () => null);
  const saving = useSyncExternalStore(store.subscribe, store.isSaving, () => false);

  return {
    /** The logs to show. Empty until the person's own have been read, so a stand-in never flashes first. */
    logs: !ready ? NO_LOGS : own.length > 0 ? own : standIn,
    /** True when these are the person's own logs, and not the stand-in. */
    own: ready && own.length > 0,
    /** False until the logs have been read. */
    ready,
    /** True when the server could not say what the person has logged. Nothing is shown then, and `retry` asks again. */
    failed: status === "failed",
    retry: store.retry,
    /** Where the logs are kept: the person's account, or this browser. Null until that is known. */
    keptIn,
    /** True while something shown here is still on its way to the account, so the server may not have it yet. */
    saving,
    /**
     * Changes the person's own logs. `change` gets them as they are and gives them as they should be.
     * Resolves once the change is kept: true when it is really in the account or in this browser.
     */
    change: (apply: (logs: MyLog[]) => MyLog[]): Promise<boolean> => {
      const before = store.read();
      const after = apply(before);
      if (after === before) return Promise.resolve(true);
      store.write(after);
      return store.kept();
    },
  };
}

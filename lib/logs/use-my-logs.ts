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

  return {
    /** The logs to show. Empty until the person's own have been read, so a stand-in never flashes first. */
    logs: !ready ? NO_LOGS : own.length > 0 ? own : standIn,
    /** True when these are the person's own logs, and not the stand-in. */
    own: ready && own.length > 0,
    /** False until the logs have been read. */
    ready,
    /** Changes the person's own logs. `change` gets them as they are and gives them as they should be. */
    change: (apply: (logs: MyLog[]) => MyLog[]) => {
      const before = store.read();
      const after = apply(before);
      if (after !== before) store.write(after);
    },
  };
}

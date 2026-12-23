import type { MyLog } from "./mine";

/** What turns one list of logs into another. */
export type LogChanges = {
  /** Logs whose id was not there before. */
  added: MyLog[];
  /** Logs whose id was there before, as they were and as they are now. */
  changed: { from: MyLog; to: MyLog }[];
  /** The ids that are gone. */
  removed: string[];
};

/**
 * The added, changed and removed logs between two lists.
 *
 * Logs are matched by id. A log counts as changed when the list now holds a different object under its id:
 * every change to a log makes a new object (see lib/logs/mine.ts), so the very same object is the very same log,
 * and twenty thousand untouched logs cost nothing to compare. The order of a list means nothing here.
 */
export function changesBetween(before: MyLog[], after: MyLog[]): LogChanges {
  const changes: LogChanges = { added: [], changed: [], removed: [] };
  if (before === after) return changes;

  const was = new Map(before.map((log) => [log.id, log]));
  const still = new Set<string>();
  for (const log of after) {
    // An id that is in the new list twice is taken once, as the store itself would read it back.
    if (still.has(log.id)) continue;
    still.add(log.id);
    const from = was.get(log.id);
    if (from === undefined) changes.added.push(log);
    else if (from !== log) changes.changed.push({ from, to: log });
  }
  for (const log of before) {
    if (!still.has(log.id)) changes.removed.push(log.id);
  }
  return changes;
}

/** True when nothing was added, changed or removed. */
export function nothingChanged(changes: LogChanges): boolean {
  return changes.added.length + changes.changed.length + changes.removed.length === 0;
}

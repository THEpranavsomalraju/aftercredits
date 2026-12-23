import type { MyLog } from "./mine";
import { idSchema } from "./wire";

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

/** No changes at all. */
export const NO_CHANGES: LogChanges = { added: [], changed: [], removed: [] };

/** How many logs these changes add, change and remove. */
export function countChanges(changes: LogChanges): number {
  return changes.added.length + changes.changed.length + changes.removed.length;
}

/**
 * The list with these changes made to it: what they remove is gone, what they change is as they say, and what
 * they add is at the end. A log to add whose id is in the list already is left out, so making the same changes
 * twice is the same as making them once. The same list comes back when nothing in it would change.
 */
export function withChanges(logs: MyLog[], changes: LogChanges): MyLog[] {
  const gone = new Set(changes.removed);
  const now = new Map(changes.changed.map(({ to }) => [to.id, to]));
  const here = new Set(logs.map((log) => log.id));
  const added = changes.added.filter((log) => !here.has(log.id) && !gone.has(log.id));
  const touched = logs.some((log) => gone.has(log.id) || now.has(log.id));
  if (!touched && added.length === 0) return logs;
  return [...logs.filter((log) => !gone.has(log.id)).map((log) => now.get(log.id) ?? log), ...added];
}

/**
 * Of changes that were not saved, the ones `logs` shows are still to be made: a log to add that is not there,
 * a log to remove that still is, and a change to a log that is there. `logs` is the account as it was read after
 * the changes were sent, so a change that was saved while its answer was lost is not counted as not saved.
 */
export function stillToMake(changes: LogChanges, logs: MyLog[]): LogChanges {
  const here = new Set(logs.map((log) => log.id));
  return {
    added: changes.added.filter((log) => !here.has(log.id)),
    changed: changes.changed.filter(({ to }) => here.has(to.id)),
    removed: changes.removed.filter((id) => here.has(id)),
  };
}

/**
 * `after` with an id the account can take on every log that was not in `before`. The account knows a log by a
 * lower-case uuid. A log from our own download keeps the id it had, which a browser may have made another way
 * ("kept-27205"), and the account would refuse that log. It is the same log under a new id: whether a log is here
 * already is then decided by its film and day (addLogs in lib/logs/mine.ts). The same list comes back when every id fits.
 */
export function withAccountIds(before: MyLog[], after: MyLog[], newId: () => string): MyLog[] {
  if (after === before) return after;
  const was = new Set(before.map((log) => log.id));
  const fits = (id: string) => idSchema.safeParse(id).data === id;
  if (after.every((log) => was.has(log.id) || fits(log.id))) return after;
  return after.map((log) => (was.has(log.id) || fits(log.id) ? log : { ...log, id: newId() }));
}

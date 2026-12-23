import { filmKeyOf, type MyLog } from "./mine";
import { idSchema } from "./wire";

// Moving the logs a browser kept into the person's account. A plain function of what it is given: nothing here
// reads the browser, the account or the clock, and new ids are passed in.

export type LogsToMove = {
  /** The logs to add to the account, as the account takes them. In the browser's order. */
  toMove: MyLog[];
  /** The browser's logs the account already holds. Only these may ever be deleted from the browser. */
  alreadyThere: MyLog[];
  /** The browser's logs that cannot be added. They stay in the browser. */
  cannotMove: MyLog[];
};

const isUuid = (id: string) => idSchema.safeParse(id).success;

/** The parts of a log a person wrote or chose, which must not be lost with the browser's copy. */
const SAID = ["rating", "howWatched", "cut", "versionNote", "where", "watchedWith"] as const;

/** True when the account's log says everything the browser's does, so nothing is lost if the browser's goes. */
function saysAll(account: MyLog, browser: MyLog): boolean {
  if (browser.text !== "" && browser.text !== account.text) return false;
  if (SAID.some((part) => browser[part] !== undefined && browser[part] !== account[part])) return false;
  return (browser.tags ?? []).every((tag) => account.tags?.includes(tag));
}

/**
 * Sorts the logs a browser kept by what moving them into the account means.
 *
 * MOVING TWICE ADDS NOTHING. A log keeps its own id, and the account saves one id once. A log is also in the
 * account already by the import's own rule (addLogs in lib/logs/mine.ts): the same film has a log there on the
 * same day, or the browser's log has no day and the film has any log there.
 *
 * - A log the account holds under the same id is already there.
 * - A log the account holds by the rule is already there when the account's log says everything this one does.
 *   When this one says more (words, a rating, a detail the account's lacks), it is not added, because the film
 *   would then be logged twice for one day, and it is not "already there" either, because deleting it would lose
 *   what it says. It cannot be moved, and stays in the browser.
 * - A log with no TMDB id cannot be moved: the account knows a film only by that.
 * - Every other log is moved as it is: the same id, the moment it was first logged, its import and its privacy.
 *   An id that is not a uuid (the films an old import kept are "kept-27205") gets a new one, because the account
 *   takes no other kind. The same goes for an import's id, and logs of one import still share one afterwards.
 *
 * Only the account's other logs count for the rule. A log that came from this browser is matched by its id alone,
 * so two logs the browser holds of one film on one day are both moved.
 */
export function logsToMove(inAccount: MyLog[], fromBrowser: MyLog[], newId: () => string): LogsToMove {
  const held = new Set(inAccount.map((log) => log.id.toLowerCase()));
  const fromHere = new Set(fromBrowser.map((log) => log.id.toLowerCase()));
  const others = new Map<string, MyLog[]>();
  for (const log of inAccount) {
    if (fromHere.has(log.id.toLowerCase())) continue;
    const key = filmKeyOf(log.film);
    const ofFilm = others.get(key);
    if (ofFilm) ofFilm.push(log);
    else others.set(key, [log]);
  }

  const result: LogsToMove = { toMove: [], alreadyThere: [], cannotMove: [] };
  const imports = new Map<string, string>();

  for (const log of fromBrowser) {
    if (log.film.tmdbId === undefined) {
      result.cannotMove.push(log);
      continue;
    }
    if (held.has(log.id.toLowerCase())) {
      result.alreadyThere.push(log);
      continue;
    }
    const ofFilm = others.get(filmKeyOf(log.film)) ?? [];
    const same = log.watchedOn === undefined ? ofFilm : ofFilm.filter((one) => one.watchedOn === log.watchedOn);
    if (same.length > 0) {
      if (same.some((one) => saysAll(one, log))) result.alreadyThere.push(log);
      else result.cannotMove.push(log);
      continue;
    }

    let importId = log.importId;
    if (importId !== undefined && !isUuid(importId)) {
      importId = imports.get(importId) ?? newId();
      imports.set(log.importId!, importId);
    }
    const id = isUuid(log.id) ? log.id.toLowerCase() : newId();
    result.toMove.push(id === log.id && importId === log.importId ? log : { ...log, id, ...(importId !== undefined && { importId }) });
  }
  return result;
}

import { filmKeyOf, type MyLog } from "./mine";
import { uuidFromName } from "./uuid";
import { idSchema } from "./wire";

// Moving the logs a browser kept into the person's account. Plain functions of what they are given: nothing here
// reads the browser, the account or the clock, and nothing here is random.

export type LogsToMove = {
  /** The logs to add to the account: each as the browser holds it, and as the account takes it. In the browser's order. */
  toMove: { from: MyLog; as: MyLog }[];
  /** The browser's logs the account already holds. ONLY THESE MAY EVER BE DELETED FROM THE BROWSER. */
  alreadyThere: MyLog[];
  /** The browser's logs of a film and day the account has a different log for. Not added, not deleted. */
  differ: MyLog[];
  /** The browser's logs with no TMDB id. The account knows a film only by that, so they can never be added. */
  noFilm: MyLog[];
};

const isUuid = (id: string) => idSchema.safeParse(id).success;

/** The namespace for ids made here. It only has to stay the same for ever. */
const MOVED_IDS = "5f0b6c1e-7a52-4a3e-9d0c-2b1f6e8a4c37";

/**
 * The id a browser's log has in one person's account. A uuid stays what it is. An id of another kind (the films
 * an old import kept are "kept-27205") cannot be taken, so it gets a uuid worked out from the person and the old
 * id. That is always the same one, so sending the log again, on any day, saves it once.
 *
 * The person is part of the name because an id belongs to one account. "kept-27205" is in every browser that
 * imported that film the old way, and two people's logs must not end up asking for one id.
 */
export function accountIdOf(id: string, person: string): string {
  return isUuid(id) ? id.toLowerCase() : uuidFromName(`${person}:log:${id}`, MOVED_IDS);
}

/** The same for an import's id, so the logs of one old import still share one import afterwards. */
function accountImportIdOf(importId: string, person: string): string {
  return isUuid(importId) ? importId.toLowerCase() : uuidFromName(`${person}:import:${importId}`, MOVED_IDS);
}

/** The parts of a log a person wrote or chose. When the browser's log has one, the account's must have the same. */
const SAID = ["rating", "howWatched", "cut", "versionNote", "where", "watchedWith"] as const;
/** The yes-or-no parts. Left out means no, and the two logs must agree on each. */
const CHOICES = ["didNotFinish", "rewatch", "onlyMe", "unpublished", "spoilers"] as const;

/**
 * True when the account's log is the browser's log over again: it says everything the browser's says, the same
 * way, and was made at the same moment. Only then is nothing lost when the browser's copy is deleted.
 */
function isTheSameLog(account: MyLog, browser: MyLog): boolean {
  if (Date.parse(account.loggedAt) !== Date.parse(browser.loggedAt)) return false;
  if (browser.text !== "" && browser.text !== account.text) return false;
  if (SAID.some((part) => browser[part] !== undefined && browser[part] !== account[part])) return false;
  if (CHOICES.some((choice) => Boolean(browser[choice]) !== Boolean(account[choice]))) return false;
  return (browser.tags ?? []).every((tag) => account.tags?.includes(tag));
}

/**
 * Sorts the logs a browser kept by what moving them into `person`'s account means.
 *
 * MOVING TWICE ADDS NOTHING. Every log has one id in the account (accountIdOf), and the account saves an id once.
 *
 * - A log whose id the account holds is already there. A log this browser sent is only ever found that way.
 * - Otherwise the import's own rule (addLogs in lib/logs/mine.ts) says whether the film is logged already: the
 *   account has another log of the film on the same day, or the browser's log has no day and the film has any.
 *   The log is then not added, so the film is not logged twice for one day.
 *   It is "already there" only when one of those logs is the same log over again (isTheSameLog), and each of the
 *   account's logs stands for one of the browser's at most. Any other is in `differ`: it stays in the browser,
 *   because deleting it would lose what it says.
 * - A log with no TMDB id cannot be moved.
 * - Every other log is moved as it is: the moment it was first logged, its import, its privacy.
 */
export function logsToMove(inAccount: MyLog[], fromBrowser: MyLog[], person: string): LogsToMove {
  const held = new Set(inAccount.map((log) => log.id.toLowerCase()));
  const idOf = new Map(fromBrowser.map((log) => [log, accountIdOf(log.id, person)]));
  const fromHere = new Set(idOf.values());
  // The account's logs that did not come from this browser, by film.
  const others = new Map<string, MyLog[]>();
  for (const log of inAccount) {
    if (fromHere.has(log.id.toLowerCase())) continue;
    const key = filmKeyOf(log.film);
    const ofFilm = others.get(key);
    if (ofFilm) ofFilm.push(log);
    else others.set(key, [log]);
  }

  const result: LogsToMove = { toMove: [], alreadyThere: [], differ: [], noFilm: [] };
  /** The ids in the account that already stand for one of the browser's logs. */
  const taken = new Set<string>();

  for (const log of fromBrowser) {
    if (log.film.tmdbId === undefined) {
      result.noFilm.push(log);
      continue;
    }
    const id = idOf.get(log)!;
    // Two of the browser's logs under one id (the same uuid in capitals and not) are not one log. Only the first has the id.
    if (taken.has(id)) {
      result.differ.push(log);
      continue;
    }
    if (held.has(id)) {
      taken.add(id);
      result.alreadyThere.push(log);
      continue;
    }
    const ofFilm = others.get(filmKeyOf(log.film)) ?? [];
    const sameDay = log.watchedOn === undefined ? ofFilm : ofFilm.filter((one) => one.watchedOn === log.watchedOn);
    if (sameDay.length > 0) {
      const twin = sameDay.find((one) => !taken.has(one.id.toLowerCase()) && isTheSameLog(one, log));
      if (twin) {
        taken.add(twin.id.toLowerCase());
        result.alreadyThere.push(log);
      } else result.differ.push(log);
      continue;
    }

    taken.add(id);
    const importId = log.importId === undefined ? undefined : accountImportIdOf(log.importId, person);
    result.toMove.push({ from: log, as: id === log.id && importId === log.importId ? log : { ...log, id, ...(importId !== undefined && { importId }) } });
  }
  return result;
}

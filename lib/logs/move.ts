import { toAdd } from "./account";
import { filmKeyOf, type MyLog } from "./mine";
import { uuidFromName } from "./uuid";
import { batchAddSchema, idSchema, notInTheFuture, type BatchAdd } from "./wire";

// Moving the logs a browser kept into the person's account. Plain functions of what they are given: nothing here
// reads the browser or the account, nothing here is random, and the clock is handed in.

export type LogsToMove = {
  /** The logs to add to the account: each as the browser holds it, and as the account takes it. In the browser's order. */
  toMove: { from: MyLog; as: MyLog }[];
  /** The browser's logs the account already holds. ONLY THESE MAY EVER BE DELETED FROM THE BROWSER. */
  alreadyThere: MyLog[];
  /** The browser's logs the account has a different log for: under the same id, or of the same film and day. Not added, not deleted. */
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

/**
 * A log as the account keeps it, worked out with the server's own schema for a log a batch adds (batchAddSchema):
 * the words trimmed, the spoiler mark dropped when there are no words, the tags tidied. Null when the server
 * would not take the log at all. The log must have an id the account can take (see accountIdOf).
 */
function asKept(log: MyLog): BatchAdd | null {
  if (log.film.tmdbId === undefined) return null;
  const checked = batchAddSchema.safeParse(toAdd(log, log.film.tmdbId));
  return checked.success ? checked.data : null;
}

/** The parts of a log a person may leave out. */
const MAY_SAY = ["rating", "watchedOn", "howWatched", "cut", "versionNote", "where", "watchedWith"] as const;
/** The film, and the yes-or-no parts. Two logs must agree on each. */
const MUST_AGREE = ["tmdbId", "didNotFinish", "onlyMe", "spoilers", "unpublished", "rewatch"] as const;

/**
 * True when nothing is lost by deleting the browser's log, because the account's log says it all. Both are
 * compared as the account keeps a log (asKept), so words the server trimmed are not a difference. A log's import
 * is not compared: it is how the log came, not what it says.
 *
 * `sent` is the browser's log under its id in the account.
 *
 * - The account's log of the SAME ID is that log. It must say exactly the same, part for part. It differs only
 *   when one of the two was changed, and then the browser's may be the one the person means.
 *   The server never keeps a moment later than its own clock (notInTheFuture), so the account's moment is the
 *   browser's, or the earlier moment the server's clock read when it took the log.
 * - Another log of the film and day must say everything the browser's says, the same way, and may say more.
 *   The two must have been made at the same moment.
 */
export function saysTheSame(account: MyLog, sent: MyLog, now: Date): boolean {
  const theirs = asKept(account);
  const ours = asKept(sent);
  if (theirs === null || ours === null) return false;
  const sameId = account.id.toLowerCase() === sent.id.toLowerCase();
  if (MUST_AGREE.some((part) => theirs[part] !== ours[part])) return false;
  if (MAY_SAY.some((part) => theirs[part] !== ours[part] && (sameId || ours[part] !== undefined))) return false;
  if (theirs.text !== ours.text && (sameId || ours.text !== "")) return false;
  if (!ours.tags.every((tag) => theirs.tags.includes(tag)) || (sameId && theirs.tags.length !== ours.tags.length)) return false;
  const kept = notInTheFuture(sent.loggedAt, sameId ? new Date(account.loggedAt) : now);
  return Date.parse(kept) === Date.parse(account.loggedAt);
}

/**
 * Sorts the logs a browser kept by what moving them into `person`'s account means.
 *
 * MOVING TWICE ADDS NOTHING. Every log has one id in the account (accountIdOf), and the account saves an id once.
 *
 * A LOG IS "ALREADY THERE" ONLY WHEN THE ACCOUNT'S LOG SAYS WHAT IT SAYS (saysTheSame), however it was found.
 *
 * - A log whose id the account holds is that log. A log this browser sent is only ever found that way. When the
 *   account's says something else (it was changed in one place, or another browser kept the same old import with
 *   another rating), the browser's is in `differ`.
 * - Otherwise the import's own rule (addLogs in lib/logs/mine.ts) says whether the film is logged already: the
 *   account has another log of the film on the same day, or the browser's log has no day and the film has any.
 *   The log is then not added, so the film is not logged twice for one day. It is already there when one of those
 *   says the same, and each of the account's logs stands for one of the browser's at most. Any other is in `differ`.
 * - `differ` stays in the browser, because deleting it would lose what it says.
 * - A log with no TMDB id cannot be moved.
 * - Every other log is moved as it is: the moment it was first logged, its import, its privacy.
 */
export function logsToMove(inAccount: MyLog[], fromBrowser: MyLog[], person: string, now: Date): LogsToMove {
  const held = new Map(inAccount.map((log) => [log.id.toLowerCase(), log]));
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
    const importId = log.importId === undefined ? undefined : accountImportIdOf(log.importId, person);
    /** The log as the account takes it. */
    const as = id === log.id && importId === log.importId ? log : { ...log, id, ...(importId !== undefined && { importId }) };
    // Two of the browser's logs under one id (the same uuid in capitals and not) are not one log. Only the first has the id.
    if (taken.has(id)) {
      result.differ.push(log);
      continue;
    }
    const sameId = held.get(id);
    if (sameId !== undefined) {
      taken.add(id);
      if (saysTheSame(sameId, as, now)) result.alreadyThere.push(log);
      else result.differ.push(log);
      continue;
    }
    const ofFilm = others.get(filmKeyOf(log.film)) ?? [];
    const sameDay = log.watchedOn === undefined ? ofFilm : ofFilm.filter((one) => one.watchedOn === log.watchedOn);
    if (sameDay.length > 0) {
      const twin = sameDay.find((one) => !taken.has(one.id.toLowerCase()) && saysTheSame(one, as, now));
      if (twin) {
        taken.add(twin.id.toLowerCase());
        result.alreadyThere.push(log);
      } else result.differ.push(log);
      continue;
    }

    taken.add(id);
    result.toMove.push({ from: log, as });
  }
  return result;
}

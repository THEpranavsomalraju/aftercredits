import { LOG_BATCH_FILM_TRIES, LOG_BATCH_IMPORTS_MAX, LOG_BATCH_MAX, LOG_BATCH_WAIT_MAX_MS, LOG_BATCH_WAITS_MAX, LOG_BATCH_MAX_CHARS, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_TRIES, LOG_SAVE_WAIT_MAX_MS, LOG_SAVE_WAITS_MAX } from "@/lib/config";
import { ask, NO_ANSWER, refusal, retryAfterMs, type Answer } from "@/lib/api/ask";
import { countChanges, type LogChanges } from "./changes";
import type { LogChangeToSend } from "./edit";
import type { MyLog } from "./mine";
import {
  batchAddSchema,
  batchAnswerSchema,
  batchChangeSchema,
  idSchema,
  logAnswerSchema,
  logsAnswerSchema,
  removedAnswerSchema,
  SIGNED_IN_AS_SOMEONE_ELSE,
  type NewLog,
} from "./wire";

// The browser's side of the routes under /api/v1/me/logs: how the log store (lib/logs/store.ts) reads and writes
// a log that is kept in the person's account. Nothing here keeps anything, and nothing here touches what this
// browser stored before: that may be another person's.

const LOGS_ROUTE = "/api/v1/me/logs";

// Both moved to lib/api/ask.ts, which every kind of thing kept in the account uses. The logs' callers still find them here.
export { NO_ANSWER, retryAfterMs };

/**
 * The line for a new log whose id the account already holds for another film. The same words the server uses for
 * an id it cannot take (idTaken in lib/logs/answers.ts): only a fresh start, which makes a new id, gets past it.
 */
export const ID_USED = "That log wasn’t saved. Reload the page and log it again.";

/** What the server says about where the person's log is kept. "failed" is when it could not say. */
export type AccountLogs =
  /** `person` is who the server took the reader to be. Every write sends it back (see SIGNED_IN_AS_HEADER). */
  { keptIn: "account"; person: string; logs: MyLog[] } | { keptIn: "browser" } | "failed";

/**
 * What came of sending one new log: the log as the account now holds it, or why not, in words for the person.
 * `someoneElse` is true when the server said another person is signed in now, so the logs on screen are not theirs.
 */
export type Added = { ok: true; log: MyLog } | { ok: false; reason: string; someoneElse?: boolean };

/** What came of removing one log: it is gone from the account, or why not, in words for the person. */
export type Removed = { ok: true } | { ok: false; reason: string; someoneElse?: boolean };

/** How far sending changes has got: how many of them have an answer that they are saved, of how many in all. */
export type SaveProgress = { done: number; total: number };

/**
 * Why the account refused a log for good, so that sending it again cannot help. The first three are the server's
 * own reasons (lib/logs/wire.ts). "other" is everything else: a log the rules refuse, or one that is not there.
 */
export type RefusedFor = "film-not-found" | "full" | "too-much-text" | "other";

/** How many logs were refused for good, by reason. A reason nothing was refused for is left out. */
export type Refused = Partial<Record<RefusedFor, number>>;

/** What came of sending changes. */
export type SavedChanges = {
  /** The logs as the account now holds them. */
  saved: MyLog[];
  /** How many added, changed or removed logs the account did not take. */
  notSaved: number;
  /** True when sending the same changes again might save some of those: the site or a film could not be reached. */
  tryAgain: boolean;
  /** True when the server said another person is signed in now. */
  someoneElse: boolean;
  /** The changes that were not saved and may be when they are sent again. Sending these, and only these, is trying again. */
  left: LogChanges;
  /** The ones that sending again cannot save, counted by reason. `notSaved` is these and `left` together. */
  refused: Refused;
  /**
   * Set when the server asked for a pause longer than this write waits by itself (429): how many milliseconds
   * from now it said to wait, or null when it did not say. What was not sent is in `left`.
   */
  askedToWaitMs?: number | null;
};

/** The keeper for a log kept in the account. It is passed in, so the store's rules can be tested without a server. */
export type AccountKeeper = {
  /** Asks where the log is kept and, when that is the account, reads all of it. Never throws. */
  load: () => Promise<AccountLogs>;
  /** Sends one new log from the log window. Never throws. */
  add: (person: string, log: NewLog) => Promise<Added>;
  /**
   * Sends a change to one log the account holds, as the body of PATCH /me/logs/:id, and gives the log back as it
   * was saved. That route checks a review as the log window's does. The browser is told to finish sending it
   * after the page has gone (`outlivesPage` in lib/api/ask.ts). Never throws.
   */
  change: (person: string, id: string, change: LogChangeToSend) => Promise<Added>;
  /**
   * Removes one log the account holds, with DELETE /me/logs/:id, and is sent the same way. A log that is gone
   * already is removed, which is what was asked for. Never throws.
   */
  remove: (person: string, id: string) => Promise<Removed>;
  /**
   * Sends what was added, changed and removed, in as many requests as it takes. Never throws.
   * `onProgress` is told after every request how many of the changes are saved so far.
   */
  save: (person: string, changes: LogChanges, onProgress?: (progress: SaveProgress) => void) => Promise<SavedChanges>;
};

/** True when a refusal means the person the logs were read for is not signed in any more: nobody is, or another person. */
const notThem = (status: number, reason: string | null) => status === 401 || (status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * How long to wait before sending the same request again, when the server asked the browser to slow down (a 429
 * from a rate limit, lib/limits) and the wait is no longer than `longestMs`. Null for any other answer, for a
 * longer wait, and for one that does not say how long: the person is told about those.
 */
function shortWait(answer: Answer, longestMs: number): number | null {
  if (!answer.answered || answer.status !== 429 || answer.retryAfterMs === null) return null;
  return answer.retryAfterMs <= longestMs ? answer.retryAfterMs : null;
}

type WholeLog = { keptIn: "account"; person: string; logs: MyLog[]; total: number };

/** Reads every page once. `total` is how many logs the server said the person has, on the last page. */
async function readEveryPage(): Promise<WholeLog | { keptIn: "browser" } | "failed"> {
  const logs: MyLog[] = [];
  let person: string | null = null;
  let after: string | null = null;
  // Every page holds at least one log, and its last id is where the next one starts.
  for (;;) {
    const answer = await ask("GET", after === null ? LOGS_ROUTE : `${LOGS_ROUTE}?after=${encodeURIComponent(after)}`);
    if (!answer.answered || !answer.ok) return "failed";
    const page = logsAnswerSchema.safeParse(answer.body);
    if (!page.success) return "failed";
    if (page.data.keptIn === "browser") return { keptIn: "browser" };
    // Someone else signed in between two pages, or the server gave the same page again.
    if ((person !== null && page.data.person !== person) || (after !== null && page.data.next === after)) return "failed";
    person = page.data.person;
    logs.push(...page.data.logs);
    after = page.data.next;
    if (after === null) return { keptIn: "account", person, logs, total: page.data.total };
  }
}

/** The keeper that talks to this site's own routes. `wait` is passed in by tests, so they need not wait. */
export function accountKeeper(wait: (ms: number) => Promise<void> = pause): AccountKeeper {
  type Sent = { ok: true; made: boolean; log: MyLog } | { ok: false; reason: string; someoneElse?: boolean };

  /**
   * Sends one log, or one change to it, until an answer comes: at most LOG_SAVE_TRIES times. Both are safe to
   * send twice. A new log carries its own id, and a change says what the log should be, not what to add to it.
   */
  async function send(method: "POST" | "PATCH", route: string, person: string, body: unknown, outlivesPage = false): Promise<Sent> {
    /** How many times this log has waited because the server asked it to slow down. */
    let waits = 0;
    for (let tries = 1; ; tries++) {
      const answer = await ask(method, route, { person, body, outlivesPage });
      // Asked to slow down. A person is watching, so only a short wait is sat through, and only LOG_SAVE_WAITS_MAX
      // times. Anything longer is theirs to know about, and the server's line says how long.
      const waitMs = waits < LOG_SAVE_WAITS_MAX && tries < LOG_SAVE_TRIES ? shortWait(answer, LOG_SAVE_WAIT_MAX_MS) : null;
      if (answer.answered) {
        const saved = logAnswerSchema.safeParse(answer.body);
        if (answer.ok && saved.success) return { ok: true, made: answer.status === 201, log: saved.data.log };
        const reason = answer.ok ? null : refusal(answer.body);
        // 503 is a film that did not load in time (filmUnavailable in lib/logs/answers.ts). It may load on the next
        // try, so the log is sent again. After the last try the person gets the server's own line.
        const mayLoadYet = answer.status === 503 && tries < LOG_SAVE_TRIES;
        if (reason !== null && !mayLoadYet && waitMs === null) return { ok: false, reason, ...(notThem(answer.status, reason) && { someoneElse: true }) };
      }
      if (tries >= LOG_SAVE_TRIES) return { ok: false, reason: NO_ANSWER };
      if (waitMs !== null) waits++;
      await wait(waitMs ?? LOG_SAVE_RETRY_WAIT_MS);
    }
  }

  return {
    async load() {
      let whole = await readEveryPage();
      // Logs were added or removed while the pages were being read, so a page may have missed some. Once more, and
      // then what was read is what shows. Nothing is ever written back from it.
      if (whole !== "failed" && whole.keptIn === "account" && whole.logs.length !== whole.total) whole = await readEveryPage();
      if (whole === "failed" || whole.keptIn === "browser") return whole;
      return { keptIn: "account", person: whole.person, logs: whole.logs };
    },

    async add(person, log) {
      const posted = await send("POST", LOGS_ROUTE, person, log);
      if (!posted.ok || posted.made) return posted.ok ? { ok: true, log: posted.log } : posted;

      // The account had a log with this id already: an earlier try was saved and its answer was lost. The person
      // may have changed the form since, so what is saved is made to say what was sent now, and only then is it saved.
      const change = differenceFromSaved(posted.log, log);
      if (change === "another-film") return { ok: false, reason: ID_USED };
      if (change === null) return { ok: true, log: posted.log };
      const changed = await send("PATCH", `${LOGS_ROUTE}/${log.id}`, person, change);
      return changed.ok ? { ok: true, log: changed.log } : changed;
    },

    async change(person, id, change) {
      const changed = await send("PATCH", `${LOGS_ROUTE}/${id}`, person, change, true);
      return changed.ok ? { ok: true, log: changed.log } : changed;
    },

    // Until an answer comes, at most LOG_SAVE_TRIES times, as `send` does. Removing a log twice removes it once.
    async remove(person, id) {
      let waits = 0;
      for (let tries = 1; ; tries++) {
        const answer = await ask("DELETE", `${LOGS_ROUTE}/${id}`, { person, outlivesPage: true });
        const waitMs = waits < LOG_SAVE_WAITS_MAX && tries < LOG_SAVE_TRIES ? shortWait(answer, LOG_SAVE_WAIT_MAX_MS) : null;
        if (answer.answered) {
          if (answer.status === 404 || (answer.ok && removedAnswerSchema.safeParse(answer.body).success)) return { ok: true };
          const reason = answer.ok ? null : refusal(answer.body);
          if (reason !== null && waitMs === null) return { ok: false, reason, ...(notThem(answer.status, reason) && { someoneElse: true }) };
        }
        if (tries >= LOG_SAVE_TRIES) return { ok: false, reason: NO_ANSWER };
        if (waitMs !== null) waits++;
        await wait(waitMs ?? LOG_SAVE_RETRY_WAIT_MS);
      }
    },

    async save(person, changes, onProgress) {
      const first = toBatches(changes);
      const sizeOfBatch = (batch: Batch) => batch.add.length + batch.change.length + batch.remove.length;
      // What is sent, and what is set aside. A log to remove that was never in the account is neither.
      const total = first.batches.reduce((sum, batch) => sum + sizeOfBatch(batch), first.setAside);
      const outcome: SavedChanges = { saved: [], notSaved: 0, tryAgain: false, someoneElse: false, left: noChanges(), refused: {} };
      const refuse = (reason: RefusedFor, count: number) => {
        if (count > 0) outcome.refused[reason] = (outcome.refused[reason] ?? 0) + count;
      };
      refuse("other", first.setAside);
      const take = finder(changes);
      const refusedSoFar = () => Object.values(outcome.refused).reduce((sum, count) => sum + count, 0);
      let done = 0;
      /** How many times this write has waited because the server asked it to slow down. */
      let waits = 0;

      /** `notSaved` is always what was refused for good and what is left to send again, together. */
      const finish = (): SavedChanges => {
        outcome.notSaved = countChanges(outcome.left) + refusedSoFar();
        outcome.tryAgain = countChanges(outcome.left) > 0;
        return outcome;
      };

      let batches = first.batches;
      for (let tries = 1; batches.length > 0; tries++) {
        /** The logs whose film did not load in time. They are sent once more when every batch has been sent. */
        const filmsToCome = noChanges();
        // One request at a time, so the server never has two writes to one person's log to put in order.
        for (const [sent, batch] of batches.entries()) {
          let answer = await ask("POST", `${LOGS_ROUTE}/batch`, { person, body: batch });
          // Asked to slow down. A short wait is waited out here, and the same request is sent again.
          for (let ms = shortWait(answer, LOG_BATCH_WAIT_MAX_MS); ms !== null && waits < LOG_BATCH_WAITS_MAX; ms = shortWait(answer, LOG_BATCH_WAIT_MAX_MS)) {
            waits++;
            await wait(ms);
            answer = await ask("POST", `${LOGS_ROUTE}/batch`, { person, body: batch });
          }
          if (answer.answered && answer.status === 429) {
            // A longer wait, or no word on how long. The requests after this one would be told the same, so none
            // is sent. All of it is kept to send again, and the person is told when.
            for (const one of batches.slice(sent)) take(one, outcome.left);
            takeAll(filmsToCome, outcome.left);
            outcome.askedToWaitMs = answer.retryAfterMs;
            return finish();
          }
          if (!answer.answered) {
            // The site cannot be reached, so the rest is not sent either. Sending all of that again may work.
            for (const one of batches.slice(sent)) take(one, outcome.left);
            takeAll(filmsToCome, outcome.left);
            return finish();
          }
          const saved = answer.ok ? batchAnswerSchema.safeParse(answer.body) : null;
          if (!saved?.success) {
            if (notThem(answer.status, refusal(answer.body))) {
              // Nothing is left to send again: what is on screen is not this person's any more.
              outcome.someoneElse = true;
              outcome.left = noChanges();
              refuse("other", total - done - refusedSoFar());
              return finish();
            }
            // This request was refused. The ones after it are still sent: one refusal must not hold back the rest.
            // A server that failed, timed out (408), or answered with something that is not an answer, may take the
            // same request later.
            if (answer.status >= 500 || answer.status === 408 || answer.ok) take(batch, outcome.left);
            else refuse("other", sizeOfBatch(batch));
            continue;
          }
          outcome.saved.push(...saved.data.saved);
          const removals = new Set(batch.remove);
          let notDone = 0;
          for (const { id, reason } of saved.data.notSaved) {
            // A log to remove that is not there is gone, which is what was asked for.
            if (reason === "not-found" && removals.has(id)) continue;
            notDone++;
            // Only a film that could not be loaded just now may load the next time. The other reasons stay true.
            // A log that cannot be found among what was sent cannot be sent again either, so it is counted as refused.
            const mayLoad = reason === "film-unavailable" && take({ add: [{ id }], change: [], remove: [] }, tries < LOG_BATCH_FILM_TRIES ? filmsToCome : outcome.left) > 0;
            if (!mayLoad) refuse(reason === "not-found" || reason === "film-unavailable" ? "other" : reason, 1);
          }
          done += sizeOfBatch(batch) - notDone;
          onProgress?.({ done, total });
        }
        batches = toBatches(filmsToCome).batches;
      }
      return finish();
    },
  };
}

const noChanges = (): LogChanges => ({ added: [], changed: [], removed: [] });

/** Moves every change in `from` to the end of `to`. */
function takeAll(from: LogChanges, to: LogChanges): void {
  to.added.push(...from.added);
  to.changed.push(...from.changed);
  to.removed.push(...from.removed);
}

/**
 * Finds the changes one request carried, by their ids, among all the changes that were to be sent. The server
 * names an id in lower case whatever case it was sent in, so ids are compared that way.
 */
function finder(all: LogChanges) {
  const added = new Map(all.added.map((log) => [log.id.toLowerCase(), log]));
  const changed = new Map(all.changed.map((change) => [change.to.id.toLowerCase(), change]));
  const idOf = (log: object) => (log as { id: string }).id.toLowerCase();
  /** Puts the changes that `batch` carried at the end of `to`, and says how many it found. */
  return (batch: { add: object[]; change: object[]; remove: string[] }, to: LogChanges): number => {
    const found = {
      added: batch.add.flatMap((log) => added.get(idOf(log)) ?? []),
      changed: batch.change.flatMap((log) => changed.get(idOf(log)) ?? []),
      removed: batch.remove,
    };
    takeAll(found, to);
    return countChanges(found);
  };
}

type Batch = { add: object[]; change: object[]; remove: string[] };

const isUuid = (id: string) => idSchema.safeParse(id).success;

/**
 * The changes as the bodies of POST /me/logs/batch: each at most LOG_BATCH_MAX logs, LOG_BATCH_MAX_CHARS of
 * words and LOG_BATCH_IMPORTS_MAX imports.
 *
 * `setAside` counts the logs that are not sent at all, because the server would never take them: the account knows
 * a film only by its TMDB id, and each log is checked here with the server's own rules (lib/logs/wire.ts). One log
 * that breaks a rule would have the whole request refused, and every log sent with it.
 */
export function toBatches(changes: LogChanges): { batches: Batch[]; setAside: number } {
  const batches: Batch[] = [];
  let setAside = 0;
  let open: Batch | null = null;
  let count = 0;
  let chars = 0;
  let imports = new Set<string>();

  /** The batch to put the next change in, which is a new one when the open one has no room. */
  function roomFor(text: string | undefined, importId?: string): Batch {
    const length = text?.length ?? 0;
    const oneMoreImport = importId !== undefined && !imports.has(importId) && imports.size >= LOG_BATCH_IMPORTS_MAX;
    if (open === null || count >= LOG_BATCH_MAX || chars + length > LOG_BATCH_MAX_CHARS || oneMoreImport) {
      open = { add: [], change: [], remove: [] };
      batches.push(open);
      count = 0;
      chars = 0;
      imports = new Set();
    }
    count++;
    chars += length;
    if (importId !== undefined) imports.add(importId);
    return open;
  }

  for (const log of changes.added) {
    const add = log.film.tmdbId === undefined ? null : toAdd(log, log.film.tmdbId);
    if (add === null || !batchAddSchema.safeParse(add).success) setAside++;
    else roomFor(log.text, log.importId).add.push(add);
  }
  for (const { from, to } of changes.changed) {
    const change = toChange(from, to);
    // Nothing the account keeps is different: only what the browser knows about the film.
    if (change === null) continue;
    const body = { id: to.id, ...change };
    if (!batchChangeSchema.safeParse(body).success) setAside++;
    else roomFor(change.text).change.push(body);
  }
  for (const id of changes.removed) {
    // An id of another kind was never in the account, so there is nothing to remove.
    if (isUuid(id)) roomFor(undefined).remove.push(id);
  }
  return { batches, setAside };
}

/** One log as a batch adds it. See batchAddSchema in lib/logs/wire.ts. */
export function toAdd(log: MyLog, tmdbId: number) {
  return {
    id: log.id,
    tmdbId,
    rating: log.rating,
    text: log.text,
    watchedOn: log.watchedOn,
    howWatched: log.howWatched,
    cut: log.cut,
    versionNote: log.versionNote,
    where: log.where,
    watchedWith: log.watchedWith,
    didNotFinish: Boolean(log.didNotFinish),
    onlyMe: Boolean(log.onlyMe),
    spoilers: Boolean(log.spoilers),
    unpublished: Boolean(log.unpublished),
    rewatch: Boolean(log.rewatch),
    tags: log.tags ?? [],
    importId: log.importId,
    loggedAt: log.loggedAt,
  };
}

/** The parts of a log a change can take away: sent as null when the log no longer has them. */
const CAN_BE_EMPTY = ["rating", "watchedOn", "howWatched", "cut", "versionNote", "where", "watchedWith"] as const;
/** The choices of a log. Left out of a log means no. */
const CHOICES = ["didNotFinish", "onlyMe", "spoilers", "unpublished", "rewatch"] as const;

type Change = { text?: string; tags?: string[] } & { [Key in (typeof CAN_BE_EMPTY)[number]]?: string | number | null } & {
  [Key in (typeof CHOICES)[number]]?: boolean;
} & {
  /** Only PATCH /me/logs/:id takes these two. See logChangeSchema in lib/logs/wire.ts. */
  detailsLine?: string | null;
  detailsFix?: NewLog["detailsFix"];
};

/**
 * What is different between a log as it was and as it is now, as a batch changes it: only the parts that differ.
 * Null when none does. See batchChangeSchema in lib/logs/wire.ts.
 */
export function toChange(from: MyLog, to: MyLog): Change | null {
  const change: Change = {};
  for (const part of CAN_BE_EMPTY) {
    if (from[part] !== to[part]) change[part] = to[part] ?? null;
  }
  for (const choice of CHOICES) {
    if (Boolean(from[choice]) !== Boolean(to[choice])) change[choice] = Boolean(to[choice]);
  }
  if (from.text !== to.text) change.text = to.text;
  if (JSON.stringify(from.tags ?? []) !== JSON.stringify(to.tags ?? [])) change.tags = to.tags ?? [];
  return Object.keys(change).length === 0 ? null : change;
}

/**
 * What must change in a log the account already holds so that it says what was sent now, as the body of
 * PATCH /me/logs/:id. Null when it already does. "another-film" when the saved log is of a different film, which
 * no change can mend.
 */
function differenceFromSaved(saved: MyLog, sent: NewLog): Change | null | "another-film" {
  if (saved.film.tmdbId !== sent.tmdbId) return "another-film";
  const change: Change = {};
  for (const part of CAN_BE_EMPTY) {
    // A part left empty is the same as a part that is not there.
    if ((saved[part] || null) !== (sent[part] || null)) change[part] = sent[part] || null;
  }
  for (const choice of ["didNotFinish", "onlyMe", "spoilers", "unpublished", "rewatch"] as const) {
    if (Boolean(saved[choice]) !== Boolean(sent[choice])) change[choice] = Boolean(sent[choice]);
  }
  if (saved.text !== sent.text) change.text = sent.text;
  // The details line goes whenever it, or anything sorted from it, differs, with what the person corrected by
  // hand, because the server sorts the line again. With no line now, the one that was saved is taken away.
  const lineDiffers = (saved.detailsLine ?? null) !== (sent.detailsLine ?? null);
  if (sent.detailsLine !== undefined && (lineDiffers || Object.keys(change).length > 0)) {
    change.detailsLine = sent.detailsLine;
    if (sent.detailsFix) change.detailsFix = sent.detailsFix;
  } else if (lineDiffers) change.detailsLine = null;
  return Object.keys(change).length === 0 ? null : change;
}

import { LOG_BATCH_IMPORTS_MAX, LOG_BATCH_MAX, LOG_BATCH_MAX_CHARS, LOG_LIMITED_WAIT_MAX_MS, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_TRIES } from "@/lib/config";
import type { LogChanges } from "./changes";
import type { MyLog } from "./mine";
import {
  batchAddSchema,
  batchAnswerSchema,
  batchChangeSchema,
  idSchema,
  logAnswerSchema,
  logsAnswerSchema,
  SIGNED_IN_AS_HEADER,
  SIGNED_IN_AS_SOMEONE_ELSE,
  type NewLog,
} from "./wire";

// The browser's side of the routes under /api/v1/me/logs: how the log store (lib/logs/store.ts) reads and writes
// a log that is kept in the person's account. Nothing here keeps anything, and nothing here touches what this
// browser stored before: that may be another person's.

const LOGS_ROUTE = "/api/v1/me/logs";

/** The line for a write that got no answer. The log may or may not be in the account, so it does not say which. */
export const NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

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
};

/** The keeper for a log kept in the account. It is passed in, so the store's rules can be tested without a server. */
export type AccountKeeper = {
  /** Asks where the log is kept and, when that is the account, reads all of it. Never throws. */
  load: () => Promise<AccountLogs>;
  /** Sends one new log from the log window. Never throws. */
  add: (person: string, log: NewLog) => Promise<Added>;
  /** Sends what was added, changed and removed, in as many requests as it takes. Never throws. */
  save: (person: string, changes: LogChanges) => Promise<SavedChanges>;
};

type Answer =
  | { answered: false }
  /** `waitMs` is how long a 429 said to wait before sending again (its Retry-After). Null when it did not say. */
  | { answered: true; ok: boolean; status: number; body: unknown; waitMs: number | null };

/** Sends one request. Never throws: a lost connection, or an answer that is not JSON, is no answer. */
async function ask(method: "GET" | "POST" | "PATCH", route: string, sent: { person?: string; body?: unknown } = {}): Promise<Answer> {
  try {
    const response = await fetch(route, {
      method,
      headers: {
        ...(sent.body !== undefined && { "Content-Type": "application/json" }),
        ...(sent.person !== undefined && { [SIGNED_IN_AS_HEADER]: sent.person }),
      },
      ...(sent.body !== undefined && { body: JSON.stringify(sent.body) }),
    });
    const seconds = Number(response.headers.get("Retry-After") ?? "");
    const waitMs = response.status === 429 && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
    return { answered: true, ok: response.ok, status: response.status, body: await response.json(), waitMs };
  } catch {
    return { answered: false };
  }
}

/** The line a route refused with, or null when it gave none we can show. */
function refusal(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

/** True when a refusal means the person the logs were read for is not signed in any more: nobody is, or another person. */
const notThem = (status: number, reason: string | null) => status === 401 || (status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * How long to wait before sending again, when the server said "wait" (a 429 from a rate limit, lib/limits) and the
 * wait is short enough to sit through. Null for any other answer, and for a wait the person should be told about.
 */
function shortWait(answer: Answer): number | null {
  if (!answer.answered || answer.waitMs === null) return null;
  return answer.waitMs <= LOG_LIMITED_WAIT_MAX_MS ? answer.waitMs : null;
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
  async function send(method: "POST" | "PATCH", route: string, person: string, body: unknown): Promise<Sent> {
    for (let tries = 1; ; tries++) {
      const answer = await ask(method, route, { person, body });
      if (answer.answered) {
        const saved = logAnswerSchema.safeParse(answer.body);
        if (answer.ok && saved.success) return { ok: true, made: answer.status === 201, log: saved.data.log };
        const reason = answer.ok ? null : refusal(answer.body);
        // 503 is a film that did not load in time (filmUnavailable in lib/logs/answers.ts). It may load on the next
        // try, so the log is sent again. After the last try the person gets the server's own line.
        const mayLoadYet = answer.status === 503 && tries < LOG_SAVE_TRIES;
        // 429 is a rate limit. After a short wait the log is sent again. A long one is the person's to know about,
        // and the server's line says how long.
        const mayWait = shortWait(answer) !== null && tries < LOG_SAVE_TRIES;
        if (reason !== null && !mayLoadYet && !mayWait) return { ok: false, reason, ...(notThem(answer.status, reason) && { someoneElse: true }) };
      }
      if (tries >= LOG_SAVE_TRIES) return { ok: false, reason: NO_ANSWER };
      await wait(shortWait(answer) ?? LOG_SAVE_RETRY_WAIT_MS);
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

    async save(person, changes) {
      const { batches, setAside } = toBatches(changes);
      const outcome: SavedChanges = { saved: [], notSaved: setAside, tryAgain: false, someoneElse: false };
      // One request at a time, so the server never has two writes to one person's log to put in order.
      for (const [sent, batch] of batches.entries()) {
        const size = batch.add.length + batch.change.length + batch.remove.length;
        let answer = await ask("POST", `${LOGS_ROUTE}/batch`, { person, body: batch });
        // 429 is a rate limit: nothing was saved, and the same request is good again after the wait.
        for (let tries = 1, ms = shortWait(answer); ms !== null && tries < LOG_SAVE_TRIES; tries++, ms = shortWait(answer)) {
          await wait(ms);
          answer = await ask("POST", `${LOGS_ROUTE}/batch`, { person, body: batch });
        }
        if (!answer.answered || answer.status === 429) {
          // The site cannot be reached, or says to wait longer than this will. Either way the rest would get the same answer.
          // So the rest is not sent, and nothing is counted as refused for good: sending it all again later may work.
          outcome.notSaved += batches.slice(sent).reduce((sum, one) => sum + one.add.length + one.change.length + one.remove.length, 0);
          outcome.tryAgain = true;
          return outcome;
        }
        const saved = answer.ok ? batchAnswerSchema.safeParse(answer.body) : null;
        if (!saved?.success) {
          // This request was refused. The ones after it are still sent: one refusal must not hold back the rest.
          outcome.notSaved += size;
          if (answer.status >= 500 || answer.ok) outcome.tryAgain = true;
          if (notThem(answer.status, refusal(answer.body))) {
            outcome.someoneElse = true;
            return outcome;
          }
          continue;
        }
        outcome.saved.push(...saved.data.saved);
        outcome.notSaved += saved.data.notSaved.length;
        // Only a film that could not be loaded just now may load the next time. The other reasons stay true.
        if (saved.data.notSaved.some((one) => one.reason === "film-unavailable")) outcome.tryAgain = true;
      }
      return outcome;
    },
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
function toAdd(log: MyLog, tmdbId: number) {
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
};

/**
 * What is different between a log as it was and as it is now, as a batch changes it: only the parts that differ.
 * Null when none does. See batchChangeSchema in lib/logs/wire.ts.
 */
function toChange(from: MyLog, to: MyLog): Change | null {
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
  for (const choice of ["didNotFinish", "onlyMe", "spoilers", "unpublished"] as const) {
    if (Boolean(saved[choice]) !== sent[choice]) change[choice] = sent[choice];
  }
  if (saved.text !== sent.text) change.text = sent.text;
  return Object.keys(change).length === 0 ? null : change;
}

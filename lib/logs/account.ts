import { LOG_BATCH_MAX, LOG_BATCH_MAX_CHARS, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_TRIES } from "@/lib/config";
import type { LogChanges } from "./changes";
import type { MyLog } from "./mine";
import { batchAnswerSchema, idSchema, logAnswerSchema, logsAnswerSchema, SIGNED_IN_AS_HEADER, type NewLog } from "./wire";

// The browser's side of the routes under /api/v1/me/logs: how the log store (lib/logs/store.ts) reads and writes
// a log that is kept in the person's account. Nothing here keeps anything, and nothing here touches what this
// browser stored before: that may be another person's.

const LOGS_ROUTE = "/api/v1/me/logs";

/** The line for a write that got no answer. The log may or may not be in the account, so it does not say which. */
export const NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

/** What the server says about where the person's log is kept. "failed" is when it could not say. */
export type AccountLogs =
  /** `person` is who the server took the reader to be. Every write sends it back (see SIGNED_IN_AS_HEADER). */
  { keptIn: "account"; person: string; logs: MyLog[] } | { keptIn: "browser" } | "failed";

/** What came of sending one new log: the log as the account now holds it, or why not, in words for the person. */
export type Added = { ok: true; log: MyLog } | { ok: false; reason: string };

/** What came of sending changes: the logs as the account now holds them, and whether every change was saved. */
export type SavedChanges = { saved: MyLog[]; complete: boolean };

/** The keeper for a log kept in the account. It is passed in, so the store's rules can be tested without a server. */
export type AccountKeeper = {
  /** Asks where the log is kept and, when that is the account, reads all of it. Never throws. */
  load: () => Promise<AccountLogs>;
  /** Sends one new log from the log window. Never throws. */
  add: (person: string, log: NewLog) => Promise<Added>;
  /** Sends what was added, changed and removed, in as many requests as it takes. Never throws. */
  save: (person: string, changes: LogChanges) => Promise<SavedChanges>;
};

type Answer = { answered: false } | { answered: true; ok: boolean; body: unknown };

/** Sends one request. Never throws: a lost connection, or an answer that is not JSON, is no answer. */
async function ask(method: "GET" | "POST", route: string, sent: { person?: string; body?: unknown } = {}): Promise<Answer> {
  try {
    const response = await fetch(route, {
      method,
      headers: {
        ...(sent.body !== undefined && { "Content-Type": "application/json" }),
        ...(sent.person !== undefined && { [SIGNED_IN_AS_HEADER]: sent.person }),
      },
      ...(sent.body !== undefined && { body: JSON.stringify(sent.body) }),
    });
    return { answered: true, ok: response.ok, body: await response.json() };
  } catch {
    return { answered: false };
  }
}

/** The line a route refused with, or null when it gave none we can show. */
function refusal(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The keeper that talks to this site's own routes. `wait` is passed in by tests, so they need not wait. */
export function accountKeeper(wait: (ms: number) => Promise<void> = pause): AccountKeeper {
  return {
    async load() {
      const logs: MyLog[] = [];
      let person: string | null = null;
      let after: string | null = null;
      // Every page holds at least one log, and its last id is where the next one starts.
      do {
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
      } while (after !== null);
      return { keptIn: "account", person, logs };
    },

    async add(person, log) {
      for (let tries = 1; ; tries++) {
        const answer = await ask("POST", LOGS_ROUTE, { person, body: log });
        if (answer.answered) {
          const saved = logAnswerSchema.safeParse(answer.body);
          if (answer.ok && saved.success) return { ok: true, log: saved.data.log };
          const reason = answer.ok ? null : refusal(answer.body);
          if (reason !== null) return { ok: false, reason };
        }
        // No answer we can read. The log carries its own id, so sending it again can never save it twice.
        if (tries >= LOG_SAVE_TRIES) return { ok: false, reason: NO_ANSWER };
        await wait(LOG_SAVE_RETRY_WAIT_MS);
      }
    },

    async save(person, changes) {
      const { batches, complete: allSendable } = toBatches(changes);
      const saved: MyLog[] = [];
      let complete = allSendable;
      // One request at a time, so the server never has two writes to one person's log to put in order.
      for (const batch of batches) {
        const answer = await ask("POST", `${LOGS_ROUTE}/batch`, { person, body: batch });
        const outcome = answer.answered && answer.ok ? batchAnswerSchema.safeParse(answer.body) : null;
        // Refused, or no answer. What the earlier requests saved stays saved, and nothing more is sent.
        if (!outcome?.success) return { saved, complete: false };
        saved.push(...outcome.data.saved);
        if (outcome.data.notSaved.length > 0) complete = false;
      }
      return { saved, complete };
    },
  };
}

type Batch = { add: object[]; change: object[]; remove: string[] };

const isUuid = (id: string) => idSchema.safeParse(id).success;

/**
 * The changes as the bodies of POST /me/logs/batch: each at most LOG_BATCH_MAX logs and LOG_BATCH_MAX_CHARS of
 * words. `complete` is false when a log cannot be sent at all: the account knows a film only by its TMDB id, and
 * a log and its import only by ids of the kind the browser makes today.
 */
export function toBatches(changes: LogChanges): { batches: Batch[]; complete: boolean } {
  const batches: Batch[] = [];
  let complete = true;
  let open: Batch | null = null;
  let count = 0;
  let chars = 0;

  /** The batch to put the next change in, which is a new one when the open one has no room. */
  function roomFor(text: string | undefined): Batch {
    const length = text?.length ?? 0;
    if (open === null || count >= LOG_BATCH_MAX || chars + length > LOG_BATCH_MAX_CHARS) {
      open = { add: [], change: [], remove: [] };
      batches.push(open);
      count = 0;
      chars = 0;
    }
    count++;
    chars += length;
    return open;
  }

  for (const log of changes.added) {
    if (log.film.tmdbId === undefined || !isUuid(log.id) || (log.importId !== undefined && !isUuid(log.importId))) {
      complete = false;
      continue;
    }
    roomFor(log.text).add.push(toAdd(log, log.film.tmdbId));
  }
  for (const { from, to } of changes.changed) {
    const change = toChange(from, to);
    // Nothing the account keeps is different: only what the browser knows about the film.
    if (change === null) continue;
    if (!isUuid(to.id)) complete = false;
    else roomFor(change.text).change.push({ id: to.id, ...change });
  }
  for (const id of changes.removed) {
    // An id of another kind was never in the account, so there is nothing to remove.
    if (isUuid(id)) roomFor(undefined).remove.push(id);
  }
  return { batches, complete };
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

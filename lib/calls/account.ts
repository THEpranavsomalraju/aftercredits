import type { Account, AccountValue, Sent } from "@/lib/account-store";
import { ask, NO_ANSWER, refusal, type Answer } from "@/lib/api/ask";
import { SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { LOGGED_AT_EARLIEST, RECORD_BATCH_MAX } from "@/lib/config";
import { filmKeyOf } from "@/lib/logs/mine";
import type { Entry } from "./model";
import { recordAnswerSchema, recordBatchAnswerSchema, type EntryToKeep, type RecordBatch, type RecordNotSavedReason } from "./wire";

// The browser's side of the routes under /api/v1/me/record: how the store in lib/calls/store.ts reads and writes a
// record that is kept in the person's account. Nothing here keeps anything, and nothing here touches what this
// browser stored before: that may be another person's.

const RECORD_ROUTE = "/api/v1/me/record";

/** The account knows a film only by its TMDB id. A made-up film on a copy with no TMDB token has none. */
export const CANNOT_KEEP_CALL = "A call on that film can’t be kept in your account.";

/** Why a batch left an entry out, in words for the person. An entry to take off that was not there is done, so it has no line. */
const REASONS: Record<Exclude<RecordNotSavedReason, "not-found">, string> = {
  full: "You have as many open calls as an account holds. Log one of those films first.",
  "film-not-found": "That film wasn’t found, so the call wasn’t kept.",
  "film-unavailable": "That film didn’t load, so the call wasn’t kept. Try again.",
};

/** A moment the server takes (lib/calls/wire.ts). Any other is left out, and the server uses its own clock. */
const takes = (moment: string) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST);

type WithTmdbId = Entry & { film: { tmdbId: number } };
const hasTmdbId = (entry: Entry): entry is WithTmdbId => entry.film.tmdbId !== undefined;

/** One entry as a request keeps it. */
function toKeep(entry: WithTmdbId): EntryToKeep {
  return {
    tmdbId: entry.film.tmdbId,
    ...(entry.mine !== undefined && { mine: entry.mine }),
    ...(entry.site && { site: entry.site }),
    ...(takes(entry.madeAt) && { madeAt: entry.madeAt }),
    // A rating's moment the server would not take is its own clock's: the rating is what matters.
    ...(entry.settled && { settled: { gave: entry.settled.gave, at: takes(entry.settled.at) ? entry.settled.at : new Date().toISOString() } }),
  };
}

/**
 * What turns one record into another: `kept` are new, or have another call or a rating now, and `removed` are
 * gone. The site's guess and the moment an entry was made never change, so they are not looked at.
 */
export function recordChanges(before: Entry[], after: Entry[]): { kept: Entry[]; removed: Entry[] } {
  const was = new Map(before.map((entry) => [filmKeyOf(entry.film), entry]));
  const is = new Set(after.map((entry) => filmKeyOf(entry.film)));
  return {
    kept: after.filter((entry) => {
      const earlier = was.get(filmKeyOf(entry.film));
      return !earlier || earlier.mine !== entry.mine || earlier.settled?.gave !== entry.settled?.gave || earlier.settled?.at !== entry.settled?.at;
    }),
    removed: before.filter((entry) => !is.has(filmKeyOf(entry.film))),
  };
}

/** A refusal, as the store is told of it. Signed out, or signed in as another person, is "someone else". */
function refused(answer: Answer): Sent<Entry[]> {
  if (!answer.answered) return { ok: false, reason: NO_ANSWER };
  const reason = answer.ok ? null : refusal(answer.body);
  const someoneElse = answer.status === 401 || (answer.status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);
  return { ok: false, reason: reason ?? NO_ANSWER, ...(someoneElse && { someoneElse }) };
}

/** The account's side of the record, through this site's own routes. */
export const recordAccount: Account<Entry[]> = {
  async load(): Promise<AccountValue<Entry[]>> {
    const answer = await ask("GET", RECORD_ROUTE);
    if (!answer.answered || !answer.ok) return "failed";
    const kept = recordAnswerSchema.safeParse(answer.body);
    if (!kept.success) return "failed";
    if (kept.data.keptIn === "browser") return { keptIn: "browser" };
    return { keptIn: "account", person: kept.data.person, value: kept.data.entries };
  },

  /**
   * A call made, changed, taken back or settled is one small request. More than RECORD_BATCH_MAX changes, which
   * only a file that settles many calls makes, go that many at a time, the entries to take off first. Each says
   * what an entry should be, so every one of these is safe to send twice.
   */
  async send(person, before, after): Promise<Sent<Entry[]>> {
    const { kept, removed } = recordChanges(before, after);
    // Nothing is sent when one entry cannot be kept: the record on screen goes back to what is saved.
    if (!kept.every(hasTmdbId)) return { ok: false, reason: CANNOT_KEEP_CALL };
    // An entry on a film with no TMDB id was never in the account, so there is nothing to take off.
    const changes = [...removed.filter(hasTmdbId).map((entry) => ({ remove: entry.film.tmdbId })), ...kept.map((entry) => ({ keep: toKeep(entry) }))];
    if (changes.length === 0) return { ok: true, value: after };

    const saved = new Map<string, Entry>();
    let problem: string | null = null;
    // One request at a time, so the server never has two writes to one person's record to put in order.
    for (let from = 0; from < changes.length; from += RECORD_BATCH_MAX) {
      const some = changes.slice(from, from + RECORD_BATCH_MAX);
      const body: RecordBatch = { keep: some.flatMap((change) => ("keep" in change ? [change.keep] : [])), remove: some.flatMap((change) => ("remove" in change ? [change.remove] : [])) };
      const answer = await ask("POST", `${RECORD_ROUTE}/batch`, { person, body, outlivesPage: true });
      const batch = answer.answered && answer.ok ? recordBatchAnswerSchema.safeParse(answer.body) : null;
      // The requests after this one are not sent. What was kept so far is read back by the store.
      if (!batch?.success) return refused(answer);
      for (const entry of batch.data.entries) saved.set(filmKeyOf(entry.film), entry);
      for (const { reason } of batch.data.notSaved) {
        if (reason !== "not-found") problem ??= REASONS[reason];
      }
    }
    if (problem !== null) return { ok: false, reason: problem };
    // Each kept entry as the database holds it, in the place it has on screen.
    return { ok: true, value: after.map((entry) => saved.get(filmKeyOf(entry.film)) ?? entry) };
  },
};

import { LOG_BATCH_WAIT_MAX_MS, LOG_BATCH_WAITS_MAX } from "@/lib/config";
import { retryAfterMs, toBatches } from "./account";
import type { MyLog } from "./mine";
import { batchAnswerSchema, SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "./wire";

// Sends the logs a browser kept to the person's account, and says what came of each one.
//
// The log store's own write (lib/logs/store.ts) says how many logs were not saved, and not which log or, for an
// id another account holds, why. The move has to know both, log by log: only a log the server said it holds may
// later be deleted from the browser, and what the card says and whether it asks again depend on why a log was
// refused. So the move asks the same route (POST /api/v1/me/logs/batch) itself, with the same bodies (toBatches
// in lib/logs/account.ts).

/**
 * Why a log was not saved, when sending it again now would not save it.
 * - "elsewhere": the account cannot take its id or its import's. Another account holds it. Nothing more is known, and nothing more is ever said.
 * - "never": TMDB has no such film, the log breaks a rule of the account's, or the server would not read the
 *   request it was in (400, 413, 422). The same log makes the same request, so no try will save it.
 * - "not-now": the account is full, or the server refused the request for a reason that is not about what it
 *   said (403, 404 and the like). It may be saved another day.
 */
export type NotMoved = "elsewhere" | "never" | "not-now";

export type Moved = {
  /**
   * The logs the server said the account holds now, by the id they were sent under, each as the account holds it.
   * That is not always what was sent: a log the person already had under that id is given back as it was, untouched.
   */
  saved: Map<string, MyLog>;
  /** The ids it refused, and why. */
  refused: Map<string, NotMoved>;
  /**
   * True when some were neither: a film could not be loaded, the site could not be reached, or the server asked
   * for a pause, so sending those again may save them. A pause is never a refusal.
   */
  mayYetSave: boolean;
  /** True when the site failed, could not be reached, or asked for a long pause. Whatever is sent next would be told the same. */
  stopped: boolean;
  /** True when the server said the person these were sent for is not signed in any more. Nothing more was sent. */
  someoneElse: boolean;
};

/** Sends logs for `person`. Never throws. */
export type MoveSender = (person: string, logs: MyLog[]) => Promise<Moved>;

const ROUTE = "/api/v1/me/logs/batch";

/** The statuses that refuse a request for what it says. The same logs make the same request, so it is refused every time. */
const REFUSED_FOR_GOOD = new Set([400, 413, 422]);

const waitFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `wait` is how a pause the server asks for is waited out. A test hands in its own. */
export const createSender = (wait: (ms: number) => Promise<void> = waitFor): MoveSender => async (person, logs) => {
  const moved: Moved = { saved: new Map(), refused: new Map(), mayYetSave: false, stopped: false, someoneElse: false };
  /** The site cannot be reached, or will not answer for now. The rest is not sent, and waits for "Try again". */
  const stop = () => {
    moved.mayYetSave = true;
    moved.stopped = true;
    return moved;
  };
  let waits = 0;
  const { batches } = toBatches({ added: logs, changed: [], removed: [] });
  const idsOf = (batch: (typeof batches)[number]) => batch.add.map((log) => (log as { id: string }).id);

  // A log that is in no request broke a rule of the account's, checked here with the server's own schema.
  const sent = new Set(batches.flatMap(idsOf));
  for (const log of logs) {
    if (!sent.has(log.id)) moved.refused.set(log.id, "never");
  }

  // One request at a time, so the server never has two writes to one person's log to put in order.
  for (const batch of batches) {
    let status: number;
    let body: unknown;
    for (;;) {
      let pause: number | null;
      try {
        const response = await fetch(ROUTE, {
          method: "POST",
          headers: { "Content-Type": "application/json", [SIGNED_IN_AS_HEADER]: person },
          body: JSON.stringify(batch),
        });
        status = response.status;
        pause = retryAfterMs(response.headers.get("Retry-After"));
        body = await response.json().catch(() => null);
      } catch {
        return stop();
      }
      // Asked to slow down. A short pause is waited out here, as the log store does, and the same request is sent again.
      if (status !== 429 || pause === null || pause > LOG_BATCH_WAIT_MAX_MS || waits >= LOG_BATCH_WAITS_MAX) break;
      waits++;
      await wait(pause);
    }

    const ok = status >= 200 && status < 300;
    const answer = ok ? batchAnswerSchema.safeParse(body) : null;
    if (answer?.success) {
      const refusedHere = new Map(answer.data.notSaved.map((one) => [one.id.toLowerCase(), one.reason]));
      const savedHere = new Map(answer.data.saved.map((log) => [log.id.toLowerCase(), log]));
      for (const id of idsOf(batch)) {
        const reason = refusedHere.get(id.toLowerCase());
        const row = savedHere.get(id.toLowerCase());
        if (reason === undefined && row !== undefined) moved.saved.set(id, row);
        // Named in neither list: nothing is known about it, so it is not counted as saved.
        else if (reason === undefined || reason === "film-unavailable") moved.mayYetSave = true;
        else moved.refused.set(id, reason === "not-found" ? "elsewhere" : reason === "film-not-found" ? "never" : "not-now");
      }
      continue;
    }

    const error = (body as { error?: unknown } | null)?.error;
    if (status === 401 || (status === 409 && error === SIGNED_IN_AS_SOMEONE_ELSE)) {
      moved.someoneElse = true;
      return moved;
    }
    // A server that failed, timed out, asked for a long pause, or answered with something that is not an answer
    // may take the same request in a while.
    if (status >= 500 || status === 408 || status === 429 || ok) return stop();
    // Any other refusal is of this request as a whole, and the next request is still sent.
    for (const id of idsOf(batch)) moved.refused.set(id, REFUSED_FOR_GOOD.has(status) ? "never" : "not-now");
  }
  return moved;
};

export const sendToAccount: MoveSender = createSender();

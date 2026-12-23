import { toBatches } from "./account";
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
 * - "never": TMDB has no such film, or the log breaks a rule of the account's. No try will save it.
 * - "not-now": the account is full, or the server refused the request. It may be saved another day.
 */
export type NotMoved = "elsewhere" | "never" | "not-now";

export type Moved = {
  /** The ids the server said the account holds now: added, or the person's own already. */
  saved: Set<string>;
  /** The ids it refused, and why. */
  refused: Map<string, NotMoved>;
  /**
   * True when some were neither: the site or a film could not be reached, or the server asked for a pause, so
   * sending those again may save them. A pause is never a refusal.
   */
  mayYetSave: boolean;
  /** True when the server said the person these were sent for is not signed in any more. Nothing more was sent. */
  someoneElse: boolean;
};

/** Sends logs for `person`. Never throws. */
export type MoveSender = (person: string, logs: MyLog[]) => Promise<Moved>;

const ROUTE = "/api/v1/me/logs/batch";

export const sendToAccount: MoveSender = async (person, logs) => {
  const moved: Moved = { saved: new Set(), refused: new Map(), mayYetSave: false, someoneElse: false };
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
    try {
      const response = await fetch(ROUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json", [SIGNED_IN_AS_HEADER]: person },
        body: JSON.stringify(batch),
      });
      status = response.status;
      body = await response.json().catch(() => null);
    } catch {
      // The site cannot be reached, so the rest is not sent either.
      moved.mayYetSave = true;
      return moved;
    }

    const ok = status >= 200 && status < 300;
    const answer = ok ? batchAnswerSchema.safeParse(body) : null;
    if (answer?.success) {
      const refusedHere = new Map(answer.data.notSaved.map((one) => [one.id.toLowerCase(), one.reason]));
      const savedHere = new Set(answer.data.saved.map((log) => log.id.toLowerCase()));
      for (const id of idsOf(batch)) {
        const reason = refusedHere.get(id.toLowerCase());
        if (reason === undefined && savedHere.has(id.toLowerCase())) moved.saved.add(id);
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
    // A server that failed, timed out, asked for a pause, or answered with something that is not an answer may
    // take the same request in a moment. The rest would be told the same, so it waits for "Try again".
    if (status >= 500 || status === 408 || status === 429 || ok) {
      moved.mayYetSave = true;
      return moved;
    }
    // Any other refusal is of this request as a whole. The same request would be refused again now.
    for (const id of idsOf(batch)) moved.refused.set(id, "not-now");
  }
  return moved;
};

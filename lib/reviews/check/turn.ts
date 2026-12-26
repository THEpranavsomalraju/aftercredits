import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { REVIEW_CHECK_TURN_SECONDS } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { personKey } from "@/lib/limits/who";

// One run at a time for one person's waiting reviews (checkWaitingOf in ./run.ts).
//
// Two saves a moment apart, or the batches of one import, each start a run. Without a turn they would read the
// same list of waiting reviews and ask the model about each one twice.
//
// The turn is a row in rate_limits, the one table the copies of the server share for things that end by
// themselves: `name` is TURN, `key` is the person as the limits hash them, `count` is a number only the run that
// holds the turn knows, and `expires_at` is when the turn ends if nobody renews it. A run the host stopped
// half-way never gives its turn back, so the turn ends by itself after REVIEW_CHECK_TURN_SECONDS. The limits'
// own sweep deletes rows that have ended, and a turn that has ended is one of them.
//
// They throw when the database cannot be reached. The caller decides what happens then.

const TURN = "review-check-turn";

/** A turn that was taken: whose it is, and the number that proves it. */
export type Turn = { key: string; proof: number };

const lasts = sql`now() + make_interval(secs => ${REVIEW_CHECK_TURN_SECONDS}::int)`;
const isTurn = (turn: Turn) => and(eq(rateLimits.name, TURN), eq(rateLimits.key, turn.key), eq(rateLimits.count, turn.proof));

/** Takes the turn for one person's reviews. Null when another run holds it now. One statement, so two runs at the same moment cannot both take it. */
export async function takeTurn(writerId: string): Promise<Turn | null> {
  const turn = { key: personKey(writerId), proof: randomInt(1, 2 ** 31 - 1) };
  const taken = await getDatabase()
    .insert(rateLimits)
    .values({ name: TURN, key: turn.key, count: turn.proof, expiresAt: lasts })
    .onConflictDoUpdate({
      target: [rateLimits.name, rateLimits.key],
      set: { count: turn.proof, expiresAt: lasts },
      // Only a turn that has ended may be taken over.
      setWhere: sql`${rateLimits.expiresAt} <= now()`,
    })
    .returning({ name: rateLimits.name });
  return taken.length > 0 ? turn : null;
}

/** Makes the turn last another REVIEW_CHECK_TURN_SECONDS from now. False when it is no longer this run's: it ended and another run took it. */
export async function keepTurn(turn: Turn): Promise<boolean> {
  const kept = await getDatabase().update(rateLimits).set({ expiresAt: lasts }).where(isTurn(turn)).returning({ name: rateLimits.name });
  return kept.length > 0;
}

/** Gives the turn back, so the next run does not wait for it to end. A turn that another run has taken since is left alone. */
export async function endTurn(turn: Turn): Promise<void> {
  await getDatabase().delete(rateLimits).where(isTurn(turn));
}

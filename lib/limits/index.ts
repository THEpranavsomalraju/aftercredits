import "server-only";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { tooMany } from "@/lib/api/answers";
import { RATE_LIMIT_PAUSE_SECONDS, RATE_LIMIT_SWEEP_ONE_IN, RATE_LIMIT_SWEEP_ROWS, RATE_LIMITS } from "@/lib/config";
import { databaseConfigured, getDatabase, logDatabaseFailure } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { addressKey, personKey } from "./who";

// The rate limits: how many times one person may do one kind of thing in a stretch of time. The rules are
// RATE_LIMITS in lib/config.ts. A route asks once, right after it knows who is asking:
//
//   const over = await refuseOverLimit("logs-write", user.id);
//   if (over) return over;
//
// The counts are rows in the database (rate_limits), because the copies of the server share nothing else.
// On a copy of the site with no database nothing is counted and nothing is limited.

/** The name of a limit: a key of RATE_LIMITS. */
export type LimitName = keyof typeof RATE_LIMITS;

export type LimitOptions = {
  /** How much this request counts for, when a limit counts something other than requests, such as films. 1 when left out. */
  cost?: number;
  /**
   * What to do when the database cannot keep count. "allow" lets the request through, so that a database that is
   * down for the counts alone does not take the site down with it. "refuse" is for the few requests where letting
   * everything through is the worse outcome.
   */
  whenDown?: "allow" | "refuse";
};

/** The largest count kept. A request that is refused still counts, so without it a flood could count past what an integer holds. */
const COUNT_MAX = 1_000_000_000;

// Kept for this copy of the server only. See RATE_LIMIT_PAUSE_SECONDS.
let notCountingUntil = 0;

/**
 * Counts one request toward a limit and says whether it is over: null when it may go on, or how many seconds
 * until the count starts again.
 *
 * `person` is the id requireUser() gave. Null counts the request against the network address it came from, for a
 * visitor who is not signed in, and can only be used where there is a request to read it from.
 *
 * It is one statement, so two requests at the same moment are both counted, on whichever copies of the server.
 * It never throws.
 */
export async function overLimit(name: LimitName, person: string | null, options: LimitOptions = {}): Promise<number | null> {
  const { cost = 1, whenDown = "allow" } = options;
  if (!databaseConfigured() || cost <= 0) return null;
  const whenNotCounting = whenDown === "refuse" ? RATE_LIMIT_PAUSE_SECONDS : null;
  if (Date.now() < notCountingUntil) return whenNotCounting;

  const { max, seconds } = RATE_LIMITS[name];
  try {
    const key = person === null ? addressKey(await headers()) : personKey(person);
    const ended = sql`${rateLimits.expiresAt} <= now()`;
    // The database's clock is the only one used, because the copies of the server do not share theirs.
    const [counted] = await getDatabase()
      .insert(rateLimits)
      .values({ name, key, count: Math.min(cost, COUNT_MAX), expiresAt: sql`now() + make_interval(secs => ${seconds}::int)` })
      .onConflictDoUpdate({
        target: [rateLimits.name, rateLimits.key],
        // Both lines read the row as it was. A stretch that has ended starts again with this request.
        set: {
          count: sql`case when ${ended} then excluded.count else least(${rateLimits.count} + excluded.count, ${COUNT_MAX}) end`,
          expiresAt: sql`case when ${ended} then excluded.expires_at else ${rateLimits.expiresAt} end`,
        },
      })
      .returning({ count: rateLimits.count, wait: sql<number>`ceil(extract(epoch from ${rateLimits.expiresAt} - now()))::int` });

    if (Math.random() * RATE_LIMIT_SWEEP_ONE_IN < 1) await sweepEnded();
    return counted.count > max ? Math.max(1, counted.wait) : null;
  } catch (error) {
    notCountingUntil = Date.now() + RATE_LIMIT_PAUSE_SECONDS * 1000;
    console.error(`Rate limit "${name}" could not be counted. This copy of the server keeps no counts for ${RATE_LIMIT_PAUSE_SECONDS} seconds.`);
    logDatabaseFailure(error);
    return whenNotCounting;
  }
}

/** The same as overLimit, as the answer for a route to return: a 429 that says when to try again, or null to go on. */
export async function refuseOverLimit(name: LimitName, person: string | null, options?: LimitOptions): Promise<Response | null> {
  const wait = await overLimit(name, person, options);
  return wait === null ? null : tooMany(wait);
}

/**
 * Deletes counts whose stretch has ended. A row that another request holds at this moment is left for next
 * time, so this never waits for a request and no request waits long for it. A failure is logged and nothing more:
 * the request that happened to run this has already been counted.
 */
export async function sweepEnded(): Promise<void> {
  try {
    // The stretch is checked again on the row itself, in case a request started it again after it was picked.
    await getDatabase().execute(sql`
      delete from rate_limits
      where expires_at <= now() and (name, key) in (
        select name, key from rate_limits where expires_at <= now() limit ${RATE_LIMIT_SWEEP_ROWS} for update skip locked
      )`);
  } catch (error) {
    logDatabaseFailure(error);
  }
}

/** For tests: forget that the database could not keep count. */
export function countAgain(): void {
  notCountingUntil = 0;
}

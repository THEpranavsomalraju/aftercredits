import { RATE_LIMITS } from "@/lib/config";
import type { TestDatabase } from "@/lib/db/test-database";
import type { LimitName } from "./index";
import { addressKey, personKey } from "./who";

// For tests only: puts a person, or a network address, at a limit without sending the requests that would get them there.

/** The headers of a request from a made-up network address, as Vercel sets them. */
export const from = (address: string) => new Headers({ "x-real-ip": address, "x-forwarded-for": address });

/**
 * Fills a limit, so that the next request counted toward it is refused. `who` is a person's id, or the headers
 * of a visitor who is not signed in. `left` leaves room for that many more.
 */
export async function fillLimit(database: TestDatabase, name: LimitName, who: string | Headers, left = 0): Promise<void> {
  const key = typeof who === "string" ? personKey(who) : addressKey(who);
  await database.$client.query(
    `insert into rate_limits (name, key, count, expires_at) values ($1, $2, $3, now() + make_interval(secs => $4))
     on conflict (name, key) do update set count = excluded.count, expires_at = excluded.expires_at`,
    [name, key, RATE_LIMITS[name].max - left, RATE_LIMITS[name].seconds],
  );
}

/** Ends every stretch that is running, as if the time had passed. */
export async function endEveryStretch(database: TestDatabase): Promise<void> {
  await database.$client.query("update rate_limits set expires_at = now() - interval '1 second'");
}

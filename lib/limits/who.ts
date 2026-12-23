import "server-only";
import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";

// Who a request is counted against, as the text kept in the rate_limits table. Never a person's id or a network
// address as it is: both are hashed with a secret first, so a row of that table cannot be traced back to anyone.

/**
 * The hash. It is keyed with DATABASE_URL: a secret only the server holds, and one that is always there when counts
 * are kept at all. Without a key, anyone who read the table could hash every network address there is and compare.
 * A new database password starts every count again, which does no harm.
 */
function hashed(kind: "person" | "address", value: string): string {
  return createHmac("sha256", process.env.DATABASE_URL ?? "").update(`${kind}:${value}`).digest("base64url");
}

/** The key for a signed-in person. */
export function personKey(userId: string): string {
  return hashed("person", userId);
}

/** The key for a visitor who is not signed in: their network, read from what the request carried. */
export function addressKey(headers: Headers): string {
  return hashed("address", networkOf(headers));
}

/**
 * The network a request came from. Vercel sets both headers itself, to the visitor's address, and drops what the
 * visitor sent in them. On a host that does not, a visitor could write their own, so check before moving the site.
 *
 * An IPv6 address is cut to its first half. The second half is the visitor's to choose, so counting whole addresses
 * would give one visitor billions of counts.
 *
 * A request with no address, which happens only away from Vercel, is "unknown", and all of those share one count.
 */
export function networkOf(headers: Headers): string {
  const sent = headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  // An IPv4 address written the IPv6 way is still that IPv4 address.
  const address = sent.trim().toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return "unknown";

  // "::" stands for as many groups of zeros as it takes to make eight.
  const [start, end] = address.split("%")[0].split("::");
  const before = start === "" ? [] : start.split(":");
  const after = end === undefined || end === "" ? [] : end.split(":");
  const groups = end === undefined ? before : [...before, ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

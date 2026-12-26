import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";

// The browser's half of the follow routes: what the People page calls when follows are kept in the account.

/** The line for a follow that got no answer. It may or may not be saved, so it does not say which. */
export const FOLLOW_NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

/** What came of sending a follow or an unfollow: saved, or why not, in words for the person. */
export type FollowSent = { ok: true } | { ok: false; reason: string };

/** The line a route refused with, or null when it gave none we can show. */
function reasonIn(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" && error !== "" ? error : null;
}

/**
 * Follows or unfollows one person through the routes. `person` is the id the server gave when the page was made:
 * it is sent back so a page that still shows someone else's follows cannot write into this account.
 * Never throws: a lost connection, or an answer that is not JSON, is no answer.
 */
export async function sendFollow(person: string, username: string, on: boolean): Promise<FollowSent> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`/api/v1/people/${encodeURIComponent(username)}/follow`, {
      method: on ? "PUT" : "DELETE",
      headers: { [SIGNED_IN_AS_HEADER]: person },
      // The button is drawn as pressed before the account has answered. A person who opens another page in that
      // moment must not lose the follow, so the browser finishes sending it after the page has gone (#367; see
      // `outlivesPage` in lib/api/ask.ts). There is no body, so the browser's limit on one never applies.
      keepalive: true,
    });
    body = await response.json();
  } catch {
    return { ok: false, reason: FOLLOW_NO_ANSWER };
  }
  if (response.ok) return { ok: true };
  // Unfollowing someone who is not followed any more is done already.
  if (!on && response.status === 404) return { ok: true };
  return { ok: false, reason: reasonIn(body) ?? FOLLOW_NO_ANSWER };
}

/** The line for a block that got no answer. It may or may not be saved, so it does not say which. */
export const BLOCK_NO_ANSWER = FOLLOW_NO_ANSWER;

/**
 * Blocks or unblocks one person through the routes. `person` is the id the server gave when the page was made:
 * it is sent back so a page that still shows someone else's things cannot write into this account.
 * Never throws: a lost connection, or an answer that is not JSON, is no answer.
 */
export async function sendBlock(person: string, username: string, on: boolean): Promise<FollowSent> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`/api/v1/people/${encodeURIComponent(username)}/block`, {
      method: on ? "PUT" : "DELETE",
      headers: { [SIGNED_IN_AS_HEADER]: person },
    });
    body = await response.json();
  } catch {
    return { ok: false, reason: BLOCK_NO_ANSWER };
  }
  if (response.ok) return { ok: true };
  // Unblocking someone whose account is gone is done already: their block went with them.
  if (!on && response.status === 404) return { ok: true };
  return { ok: false, reason: reasonIn(body) ?? BLOCK_NO_ANSWER };
}

import { SIGNED_IN_AS_HEADER } from "./signed-in-as";

// One request from the browser to this site's own routes under /api/v1. Whatever is kept in a person's account is
// read and written through here: their logs (lib/logs/account.ts) and Want to watch (lib/saved/account.ts).

/** What came of one request. No answer is a lost connection, or an answer that was not JSON. */
export type Answer = { answered: false } | { answered: true; ok: boolean; status: number; body: unknown; retryAfterMs: number | null };

/** The line for a write that got no answer. It may or may not be saved, so it does not say which. */
export const NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

/** How long a Retry-After header asks to wait, in milliseconds: it holds seconds, or a date. Null when it says neither. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (header === null || header.trim() === "") return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/**
 * Sends one request. Never throws: a lost connection, or an answer that is not JSON, is no answer.
 * `person` is who the server said this page's things belong to. A write sends it back (see SIGNED_IN_AS_HEADER),
 * so a page that still shows one person's things cannot write into another person's account.
 */
export async function ask(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  route: string,
  sent: { person?: string; body?: unknown } = {},
): Promise<Answer> {
  try {
    const response = await fetch(route, {
      method,
      headers: {
        ...(sent.body !== undefined && { "Content-Type": "application/json" }),
        ...(sent.person !== undefined && { [SIGNED_IN_AS_HEADER]: sent.person }),
      },
      ...(sent.body !== undefined && { body: JSON.stringify(sent.body) }),
    });
    const retryAfter = retryAfterMs(response.headers.get("Retry-After"));
    // A refusal to slow down or a timeout may come from in front of our routes, with a body that is not JSON.
    const body = response.status === 429 || response.status === 408 ? await response.json().catch(() => null) : await response.json();
    return { answered: true, ok: response.ok, status: response.status, body, retryAfterMs: retryAfter };
  } catch {
    return { answered: false };
  }
}

/** The line a route refused with, or null when it gave none we can show. */
export function refusal(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

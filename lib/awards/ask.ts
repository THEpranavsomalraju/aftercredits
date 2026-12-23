import { WIKIMEDIA_ANSWER_MAX_CHARS, WIKIMEDIA_QUIET_MS } from "@/lib/config";

// The one way the awards code asks Wikidata's query service and Wikipedia for anything.
// Both belong to Wikimedia, which asks programs to make few requests at a time and to stop when told to:
// https://wikitech.wikimedia.org/wiki/Robot_policy

// The requests wait in line, so we never make two at once.
let lastInLine: Promise<unknown> = Promise.resolve();

// After Wikimedia says we ask too often, we ask for nothing until this time. Milliseconds since 1970.
let quietUntil = 0;

type Options = {
  headers: Record<string, string>;
  timeoutMs: number;
};

/**
 * The text at this address. Throws when Wikimedia says no, takes too long, sends too much,
 * or has told us to stop asking for a while.
 */
export function askWikimedia(url: string, options: Options): Promise<string> {
  // Whether the request before this one worked or not, this one goes next.
  const answer = lastInLine.then(
    () => askNow(url, options),
    () => askNow(url, options),
  );
  lastInLine = answer.catch(() => undefined);
  return answer;
}

async function askNow(url: string, { headers, timeoutMs }: Options): Promise<string> {
  if (Date.now() < quietUntil) throw new Error("Wikimedia asked us to wait, so we did not ask");

  // The time limit starts here, not while waiting in line.
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });

  // 429 is "too many requests" and 503 is "too busy". Both may say how many seconds to wait.
  if (response.status === 429 || response.status === 503) {
    quietUntil = Date.now() + quietMs(response.headers.get("Retry-After"));
  }
  if (!response.ok) throw new Error(`Wikimedia answered ${response.status}`);

  const text = await response.text();
  if (text.length > WIKIMEDIA_ANSWER_MAX_CHARS) throw new Error("Wikimedia's answer was too long to read");
  return text;
}

/** How long to stop asking, in milliseconds: what Wikimedia said, and never less than WIKIMEDIA_QUIET_MS. */
export function quietMs(retryAfter: string | null): number {
  const seconds = Number(retryAfter);
  const asked = retryAfter !== null && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  return Math.max(asked, WIKIMEDIA_QUIET_MS);
}

/** Forgets the line and the wait. Only for tests. */
export function resetWikimediaForTests(): void {
  lastInLine = Promise.resolve();
  quietUntil = 0;
}

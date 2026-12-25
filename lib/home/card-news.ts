import { hasSeenReveal } from "@/lib/reveal/seen";

// "Your card is printed", on "Seen any of these?" (#336), is said once. Whether it has been said is kept in
// this browser, under the person's id, like whether they have seen the reveal before the card (lib/reveal/seen.ts).

const key = (owner: string) => `halation:card-news-told:${owner}`;

/** What this browser said the first time it was asked, for as long as the page is open: the line stays while the person is on the page. */
const firstAnswers = new Map<string, boolean>();

/**
 * True when this person has been told already, on an earlier visit in this browser, or has opened their card,
 * which is the news itself. When storage is off, nobody has been told.
 */
export function wasToldCardPrinted(owner: string): boolean {
  const known = firstAnswers.get(owner);
  if (known !== undefined) return known;
  let told = false;
  try {
    told = localStorage.getItem(key(owner)) === "true";
  } catch {
    // Storage is off. The line shows again on the next visit, which is the smaller harm.
  }
  const answer = told || hasSeenReveal(owner);
  firstAnswers.set(owner, answer);
  return answer;
}

/** Remembers that the line has been shown, for the next visit. */
export function markToldCardPrinted(owner: string): void {
  try {
    localStorage.setItem(key(owner), "true");
  } catch {
    // Nothing to do: see above.
  }
}

import { z } from "zod";
import { APPRECIATED_REVIEWS_MAX, APPRECIATIONS, type Appreciation } from "@/lib/config";

// What a reader said about other people's reviews: "Changed how I saw it", "Noticed something I missed".
// A reader sees only their own. The writer of a review sees how many people said each, and nobody
// else sees anything. NOTHING HERE MAY EVER ORDER REVIEWS, PEOPLE OR FILMS.
// Everything here is a plain function of what it is given, and a function that
// changes nothing hands back the very same list, so the caller can tell.

const appreciationSchema = z.enum(APPRECIATIONS.map((one) => one.id));

/** One review a reader said something about, and what they said. Never empty: saying nothing removes the entry. */
export const appreciatedSchema = z.object({
  reviewId: z.string().min(1).max(64),
  said: z.array(appreciationSchema).min(1).max(APPRECIATIONS.length),
});

export type Appreciated = z.infer<typeof appreciatedSchema>;

/** Before anything is known: on the server, and in a browser where nothing was said. */
export const NOTHING_SAID: Appreciated[] = [];

const NONE: Appreciation[] = [];

/**
 * Reads what the browser kept. Never throws: text that is not a list gives nothing, an entry
 * that is not one of ours is dropped on its own, and a review is there once.
 */
export function parseAppreciated(text: string): Appreciated[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return NOTHING_SAID;
  }
  if (!Array.isArray(stored)) return NOTHING_SAID;

  const all: Appreciated[] = [];
  const seen = new Set<string>();
  for (const entry of stored) {
    const parsed = appreciatedSchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.reviewId)) continue;
    seen.add(parsed.data.reviewId);
    all.push({ ...parsed.data, said: [...new Set(parsed.data.said)] });
  }
  return all.length === 0 ? NOTHING_SAID : all.slice(-APPRECIATED_REVIEWS_MAX);
}

/** What this reader said about one review. */
export function saidAbout(all: Appreciated[], reviewId: string): Appreciation[] {
  return all.find((one) => one.reviewId === reviewId)?.said ?? NONE;
}

/** Nobody can say these about their own review. `reader` is the reader's username, when they have one. */
export function canAppreciate(review: { author: string }, reader: string | null): boolean {
  return reader === null || review.author !== reader;
}

/**
 * Turns one appreciation on, or off when it was on. Nothing changes for the reader's own
 * review, or for anything that is not a review id and one of the two appreciations.
 */
export function toggleAppreciation(
  all: Appreciated[],
  review: { id: string; author: string },
  what: Appreciation,
  reader: string | null,
): Appreciated[] {
  if (!canAppreciate(review, reader)) return all;

  const before = saidAbout(all, review.id);
  const said = before.includes(what) ? before.filter((one) => one !== what) : [...before, what];
  const others = all.filter((one) => one.reviewId !== review.id);
  if (said.length === 0) return others;

  const entry = appreciatedSchema.safeParse({ reviewId: review.id, said });
  if (!entry.success) return all;
  // The newest goes last, so a full list lets go of the oldest.
  return [...others, entry.data].slice(-APPRECIATED_REVIEWS_MAX);
}

/** How many readers said each thing about one review. Only its writer is ever given this. */
export const saidTotalsSchema = z.object({
  changed: z.number().int().min(0),
  noticed: z.number().int().min(0),
});

export type SaidTotals = z.infer<typeof saidTotalsSchema>;

/**
 * What the writer reads on their own review, one line for each thing somebody said:
 * "2 people said this changed how they saw it". Empty when nobody said anything.
 */
export function saidLines(totals: SaidTotals): string[] {
  return APPRECIATIONS.flatMap(({ id, said }) => {
    const count = totals[id];
    if (count === 0) return [];
    return [`${count.toLocaleString("en-US")} ${count === 1 ? "person" : "people"} said this ${said}`];
  });
}

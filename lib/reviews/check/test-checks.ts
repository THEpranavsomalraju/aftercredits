import type { Outcome } from "./saved";
import type { Found } from "./verdict";

// For tests only: what the review check stores, built without a model.

const found = (quote: string | null): Found => (quote === null ? { present: false, quote: null } : { present: true, quote });

/** The quotes a made-up check found: a string for a yes with those words, null for a no. All three are yes unless told otherwise. */
export type FoundQuotes = { film?: string | null; reaction?: string | null; specific?: string | null; notWatched?: string | null };

/**
 * A check that answered, for saveOutcome. With nothing said it found all three, and no sign the film was not
 * watched: `answered({ specific: null })` is a text that sits in Thoughts.
 */
export function answered(quotes: FoundQuotes = {}): Outcome {
  const aboutFilm = found(quotes.film === undefined ? "the film" : quotes.film);
  const reaction = found(quotes.reaction === undefined ? "loved it" : quotes.reaction);
  const specific = found(quotes.specific === undefined ? "the ending" : quotes.specific);
  return {
    checked: true,
    verdict: {
      aboutFilm,
      reaction,
      specific,
      notWatched: found(quotes.notWatched ?? null),
      passes: aboutFilm.present && reaction.present && specific.present,
      unverified: [],
    },
    tokens: { input: 1700, output: 90 },
  };
}

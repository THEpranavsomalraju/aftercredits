import { isBareScore, quoteIsIn } from "./quotes";
import type { ReviewCheckAnswer } from "./prompt";

// What the check found in one review, once the code has looked for every quote.

/** One answer. `quote` is the review's own words, and is there exactly when the answer is yes. */
export type Found = { present: true; quote: string } | { present: false; quote: null };

/** The four questions, by the names the model answers under. */
export const QUESTIONS = ["film", "reaction", "specific", "not_watched"] as const;
export type Question = (typeof QUESTIONS)[number];

export type Verdict = {
  /** The film: does the text refer to this film? */
  aboutFilm: Found;
  /** A reaction: does it state what the writer thought or felt about it? */
  reaction: Found;
  /** Something in it: does it point to at least one thing in the film? */
  specific: Found;
  /** Does the text say the writer did not watch the film, or did not finish it? Its rating is then left out of the Everyone score (REVIEW_SAYS_NOT_WATCHED in lib/logs/saved.ts). */
  notWatched: Found;
  /** True when the first three are all yes. Not watching is not part of it. */
  passes: boolean;
  /** The questions the model said yes to with words that are not in the review. Each became a no. */
  unverified: Question[];
};

const NO: Found = { present: false, quote: null };

/**
 * The model's answers, held to the review's own words: a yes stays a yes only when its quote is in the review
 * (quoteIsIn). So the model cannot say yes without showing where, whatever the review told it to do.
 *
 * And the other two hang on the first: a reaction or a detail counts only when it is about this film, so when
 * the film is a no, both are a no here too, whatever the model answered. Not watching stands on its own.
 *
 * A reaction shown by a score alone is a no. The prompt says a bare score is not a reaction, and one changed
 * phrase in a draft of it made the model say yes to "5/5" and "★★★★" two times in three
 * (scripts/review-check/RESULTS.md). So the rule is held here as well, where no wording can move it. The quote
 * is in the review, so it is not named in `unverified`.
 */
export function toVerdict(answer: ReviewCheckAnswer, review: string): Verdict {
  const unverified: Question[] = [];
  const held = (question: Question): Found => {
    const { present, quote } = answer[question];
    if (!present) return NO;
    if (quoteIsIn(review, quote)) return { present: true, quote: quote.trim() };
    unverified.push(question);
    return NO;
  };
  const aboutFilm = held("film");
  // Both are looked for either way, so a made-up quote is still named in `unverified`.
  const reactionFound = held("reaction");
  const specificFound = held("specific");
  const reaction = aboutFilm.present && !(reactionFound.present && isBareScore(reactionFound.quote)) ? reactionFound : NO;
  const specific = aboutFilm.present ? specificFound : NO;
  const notWatched = held("not_watched");
  return { aboutFilm, reaction, specific, notWatched, passes: aboutFilm.present && reaction.present && specific.present, unverified };
}

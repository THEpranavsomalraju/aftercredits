// Is a quote really in the review? The model must show the review's own words for every yes, and this is the code
// that looks. A yes whose quote is not found becomes a no (lib/reviews/check/verdict.ts).
//
// The quote and the review are both made plain in the same way, and then the quote must be one unbroken piece of
// the review. Making plain forgives only what a careful copy can still get wrong:
//
// - Unicode's many ways to write one character. Both are put in the form NFKC, so "é" as one character equals "e"
//   with an accent after it, a full-width "Ａ" equals "A", and "…" equals "...".
// - Curved and straight quotation marks and apostrophes, and the different dashes.
// - Characters nobody sees: the zero-width space and its kin, the soft hyphen, and the marks that only choose how
//   an emoji is drawn. The zero-width joiner stays, because it makes one emoji out of several.
// - White space. Any run of spaces, tabs, line breaks and no-break spaces is one space, and the ends are trimmed.
// - Capitals. Both are made lower case.
//
// Nothing else is forgiven. A quote with a word changed, corrected, translated or left out is not in the review.

const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u02BC\u0060\u00B4]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033]/g;
const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g;
/** Zero-width space, non-joiner, word joiner, byte-order mark, soft hyphen, and the two that pick an emoji's drawing. */
const UNSEEN = /[\u200B\u200C\u2060\uFEFF\u00AD\uFE0E\uFE0F]/g;

/** A text made plain, for comparing. Never shown and never stored. */
export function plain(text: string): string {
  return text
    .normalize("NFKC")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, "-")
    .replace(UNSEEN, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

/** A quotation mark at each end, which a model may put around what it copied. */
const WRAPPED = /^["'«「『]([\s\S]+)["'»」』]$/u;

/**
 * True when the quote is one unbroken piece of the review, once both are made plain. An empty quote is never
 * in a review. A quote the model wrapped in quotation marks is also tried without them.
 */
export function quoteIsIn(review: string, quote: string): boolean {
  const wanted = plain(quote);
  if (wanted === "") return false;
  const words = plain(review);
  if (words.includes(wanted)) return true;
  const inside = WRAPPED.exec(wanted)?.[1].trim();
  return inside !== undefined && inside !== "" && words.includes(inside);
}

/** Characters people draw a star with. */
const STARS = "★☆⭐🌟✩✪✫✬✭✮✯*";
/** Only numbers, stars, punctuation, spaces and the signs a score is written with (the last is the stroke inside "½" once made plain). No letter, and no other emoji. */
const SCORE_CHARACTERS = new RegExp(`^[\\p{N}\\p{P}\\p{Z}+=%\u2044${STARS}]+$`, "u");
const NUMBER_OR_STAR = new RegExp(`[\\p{N}${STARS}]`, "u");

/**
 * True when a quote is a score and nothing else: "4/5", "10/10", "7.5", "100%", "★★½", "٥/١٠". Such a quote has
 * no word of opinion in it, so it cannot be what shows a reaction (lib/reviews/check/verdict.ts).
 *
 * It only knows scores written in numbers and stars, in any script. A score in words ("four stars", "nota 9")
 * has letters, and telling it from an opinion is the model's work, not this function's. A face or a heart is
 * not a score.
 */
export function isBareScore(quote: string): boolean {
  const made = plain(quote);
  return SCORE_CHARACTERS.test(made) && NUMBER_OR_STAR.test(made);
}

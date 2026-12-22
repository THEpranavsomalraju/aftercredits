import { TYPO_ONE_EDIT_MIN_LETTERS, TYPO_TWO_EDITS_MIN_LETTERS } from "@/lib/config";

/**
 * Forgiving text search for films.
 *
 * A search finds a film even when the title or director is typed without accents or
 * punctuation, without its leading "the", or with a letter or two wrong. Each match gets
 * a tier, and a lower tier is a better match:
 *
 *   0  the title is exactly the search             "the shining" finds "The Shining"
 *   1  the title starts with the search            "blade" finds "Blade Runner"
 *   2  a word in the title starts with the search  "runner" finds "Blade Runner"
 *   3  the title contains the search               "unner" finds "Blade Runner"
 *   4 to 7  the same four rules for the director   "villeneuve" finds "Dune"
 *   8  every search word is a word of the title or director, give or take a typo
 *                                                  "blade runenr" finds "Blade Runner"
 */

/** The four ways one text can match another, best first. The director's tiers follow the title's. */
const EXACT = 0;
const STARTS_WITH = 1;
const WORD_STARTS_WITH = 2;
const CONTAINS = 3;
const DIRECTOR_TIERS_START = 4;
const TYPO_TIER = 8;

const LEADING_ARTICLE = /^(the|a|an) (?=.)/;

/**
 * Text in the plain form both sides are compared in: lower case, no accents, "&" as "and",
 * and punctuation and repeated spaces as single spaces. Apostrophes vanish without leaving
 * a space, so "Rosemary's" and "rosemarys" are the same word.
 *
 * "Amélie" becomes "amelie". "Dr. Strangelove or: How" becomes "dr strangelove or how".
 */
export function normalise(text: string): string {
  return (
    text
      .toLowerCase()
      // NFD splits "é" into "e" and a separate accent mark, and the marks are then removed.
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/['’‘]/g, "")
      .replace(/&/g, " and ")
      // Whatever is not a letter or a digit, in any alphabet, becomes a space.
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
  );
}

/** Normalised text without a leading "the", "a" or "an". A lone "the" stays, so there is always something left. */
function withoutLeadingArticle(normalised: string): string {
  return normalised.replace(LEADING_ARTICLE, "");
}

/** How many wrong letters a search word may have. Short words must be exact, or "cat" would find "Car". */
export function editsAllowed(word: string): number {
  if (word.length >= TYPO_TWO_EDITS_MIN_LETTERS) return 2;
  if (word.length >= TYPO_ONE_EDIT_MIN_LETTERS) return 1;
  return 0;
}

/**
 * True when one word can be turned into the other with at most `limit` edits. An edit is
 * one letter added, removed or changed, or two neighbouring letters swapped ("runenr" and "runner").
 *
 * This is the usual edit-distance table, filled in one row at a time. `rows[i][j]` would be
 * the edits between the first i letters of `a` and the first j letters of `b`; only the last
 * three rows are kept. It gives up as soon as the answer cannot be within the limit.
 */
export function withinEdits(a: string, b: string, limit: number): boolean {
  if (a === b) return true;
  // Each letter of difference in length costs at least one edit.
  if (Math.abs(a.length - b.length) > limit) return false;

  let twoRowsUp: number[] = [];
  let rowAbove = Array.from({ length: b.length + 1 }, (_, j) => j);

  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const sameLetter = a[i - 1] === b[j - 1];
      row[j] = Math.min(
        rowAbove[j] + 1, // a letter removed
        row[j - 1] + 1, // a letter added
        rowAbove[j - 1] + (sameLetter ? 0 : 1), // a letter changed, or kept
      );
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      if (swapped) row[j] = Math.min(row[j], twoRowsUp[j - 2] + 1);
    }
    // Later rows never go below the smallest number in this one, so past the limit there is no way back.
    if (Math.min(...row) > limit) return false;
    twoRowsUp = rowAbove;
    rowAbove = row;
  }

  return rowAbove[b.length] <= limit;
}

/** How well normalised search text matches normalised text: EXACT to CONTAINS, or null for no match. */
function plainTier(search: string, text: string): number | null {
  if (text === search) return EXACT;
  if (text.startsWith(search)) return STARTS_WITH;
  if (text.includes(` ${search}`)) return WORD_STARTS_WITH;
  if (text.includes(search)) return CONTAINS;
  return null;
}

/** The better (lower) of two tiers, where null means no match. */
function better(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/** The part of a film that search looks at. */
type Searchable = { title: string; director: string };

/**
 * Prepares a search and returns the function that ranks one film against it: the film's
 * tier (lower is better), or null when the film does not match.
 *
 * The search text is normalised once here, and each film once per call, so ranking a few
 * thousand films stays quick.
 */
export function filmMatcher(search: string): (film: Searchable) => number | null {
  const full = normalise(search);
  const bare = withoutLeadingArticle(full);
  const words = bare.split(" ");

  // An empty search, or one of nothing but punctuation, has nothing to look for and finds nothing.
  if (full === "") return () => null;

  return (film) => {
    const title = normalise(film.title);
    const director = normalise(film.director);

    // The title is tried as typed and with the leading article dropped from both sides. That way
    // "shining" and "the shining" are both exact for "The Shining", and a half-typed "the" still
    // finds the films that start with it.
    const titleTier = better(plainTier(full, title), plainTier(bare, withoutLeadingArticle(title)));
    if (titleTier !== null) return titleTier;

    const directorTier = plainTier(full, director);
    if (directorTier !== null) return DIRECTOR_TIERS_START + directorTier;

    // Last, typos. Every search word has to be close to some word of the title or director.
    // This is also what finds a title and a director typed together: "dune villeneuve".
    const filmWords = `${title} ${director}`.split(" ");
    const everyWordIsClose = words.every((word) => {
      const limit = editsAllowed(word);
      return filmWords.some((filmWord) => withinEdits(word, filmWord, limit));
    });
    return everyWordIsClose ? TYPO_TIER : null;
  };
}

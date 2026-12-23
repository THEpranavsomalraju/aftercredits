import {
  EVERYONE_MIN_RATINGS,
  GUESS_MIN_RATINGS,
  GUESS_RATINGS_READ,
  RATING_MAX,
  RATING_MIN,
  TMDB_AVERAGE_MAX,
  TMDB_AVERAGE_MIN_VOTES,
} from "@/lib/config";
import type { Film } from "@/lib/films/types";
import { formatScore } from "@/lib/format";
import { filmKeyOf, newestFirst, yourRating, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { guessFromUsual, personLiftFrom } from "@/lib/taste/score";

// The site's guess of how a person will rate a film they have not seen: the Your taste score.
// For now it is layers 1 and 2 of that score (docs/PROJECT.md, section 5): the film's usual
// rating, plus how tough a grader the person is. Everything here is a plain function.

/** What a film usually gets, in stars, and whose number that is. */
export type UsualRating = { value: number; from: "everyone" | "tmdb" };

/**
 * A film's usual rating: our Everyone score where the film has one, and otherwise TMDB's public
 * average turned into stars. Null when it has neither, or too few people voted on TMDB to trust it.
 */
export function usualRatingOf(film: Pick<Film, "everyoneScore" | "ratingCount" | "tmdbRating">): UsualRating | null {
  if (film.ratingCount >= EVERYONE_MIN_RATINGS) return { value: film.everyoneScore, from: "everyone" };

  const tmdb = film.tmdbRating;
  if (!tmdb || tmdb.votes < TMDB_AVERAGE_MIN_VOTES) return null;
  const stars = (tmdb.average / TMDB_AVERAGE_MAX) * RATING_MAX;
  return { value: Math.min(Math.max(stars, RATING_MIN), RATING_MAX), from: "tmdb" };
}

/** One film the person rated, and what that film usually gets. Both in stars. */
export type RatedFilm = { rating: number; usual: number };

/** How tough a grader a person is, and what that was read from. It is the same for every film. */
export type Grading = {
  /** How far their ratings sit from what those films usually get, in stars, pulled toward 0. Below 0 for a tough grader. */
  lift: number;
  /** How many of their rated films it was read from: the ones that have a usual rating. */
  ratings: number;
  /** How many of their rated films could not be read, because the film has no usual rating. */
  leftOut: number;
};

/** A person's grading from the films they rated. `leftOut` is how many more they rated that have no usual rating. */
export function gradingOf(rated: RatedFilm[], leftOut = 0): Grading {
  return { lift: personLiftFrom(rated.map((film) => film.rating - film.usual)), ratings: rated.length, leftOut };
}

/** What the site says about one film for one person. */
export type SiteGuess =
  | {
      kind: "guess";
      /** The guess, to one decimal like the Everyone score. It is exactly what the line under it adds up to. */
      value: number;
      usual: UsualRating;
      /** How much the person's own grading moved it, in stars to one decimal. Below 0 for a tough grader. */
      lift: number;
      /** How many of their ratings that was read from. */
      ratings: number;
    }
  /** The person has rated too few films that count. `more` is how many more it takes, and `leftOut` how many of theirs did not count. */
  | { kind: "few-ratings"; more: number; leftOut: number }
  /** The film has no usual rating, so there is nothing to start from. */
  | { kind: "no-usual" };

/** What the guess is made from. The nudge from people with similar taste (layer 3) will be one more field here. */
export type GuessInput = {
  /** The usual rating of the film being guessed. */
  usual: UsualRating | null;
  /** How tough a grader the person is. */
  grading: Grading;
};

/**
 * THE GUESS. Every screen that states what the site expects a person to give a film asks here,
 * with made-up films and with real ones alike.
 *
 * The usual rating and the lift are each rounded to one decimal before they are added, so the
 * number shown is always the sum of the two numbers in the line under it.
 */
export function siteGuess({ usual, grading }: GuessInput): SiteGuess {
  if (!usual) return { kind: "no-usual" };
  if (grading.ratings < GUESS_MIN_RATINGS) {
    return { kind: "few-ratings", more: GUESS_MIN_RATINGS - grading.ratings, leftOut: grading.leftOut };
  }

  const shown = { ...usual, value: toOneDecimal(usual.value) };
  const lift = toOneDecimal(grading.lift);
  return { kind: "guess", value: toOneDecimal(guessFromUsual(shown.value, lift)), usual: shown, lift, ratings: grading.ratings };
}

/** A number of stars as a score shows it: 3.74 is 3.7. */
export function toOneDecimal(stars: number): number {
  return Math.round(stars * 10) / 10;
}

/** A film the person rated, by what names it. */
export type RatedLogFilm = { film: FilmRef; rating: number };

/**
 * The films a person's toughness is read from: each film once with the rating that counts for it
 * (see yourRating), newest first, at most GUESS_RATINGS_READ of them.
 */
export function ratedFilms(logs: MyLog[]): RatedLogFilm[] {
  const byFilm = new Map<string, MyLog[]>();
  for (const log of [...logs].sort(newestFirst)) {
    if (log.rating === undefined) continue;
    const key = filmKeyOf(log.film);
    const ofFilm = byFilm.get(key);
    if (ofFilm) ofFilm.push(log);
    else byFilm.set(key, [log]);
  }

  const rated: RatedLogFilm[] = [];
  for (const ofFilm of byFilm.values()) {
    const rating = yourRating(ofFilm);
    if (rating === null) continue;
    const { filmId, tmdbId } = ofFilm[0].film;
    rated.push({ film: { filmId, ...(tmdbId !== undefined && { tmdbId }) }, rating });
    if (rated.length === GUESS_RATINGS_READ) break;
  }
  return rated;
}

/** One plain line under a guess, saying what it is made from. */
export function guessLine(guess: Extract<SiteGuess, { kind: "guess" }>): string {
  const usual = formatScore(guess.usual.value);
  const start = guess.usual.from === "everyone" ? `The Everyone score is ${usual}.` : `TMDB’s average is ${usual} stars.`;
  const films = guess.ratings === GUESS_RATINGS_READ ? `your newest ${guess.ratings} films` : `${guess.ratings} films`;

  if (guess.lift === 0) return `${start} Across ${films} you rate level with most people.`;
  const [side, moves] = guess.lift < 0 ? ["lower", "takes off"] : ["higher", "adds"];
  return `${start} Across ${films} you rate ${side} than most people, which ${moves} ${formatScore(Math.abs(guess.lift))}.`;
}

/** What stands where the guess would be, when there is none. Short, because it is set as large as a score. */
export function noGuessLine(guess: Exclude<SiteGuess, { kind: "guess" }>): string {
  if (guess.kind === "no-usual") return "Too few ratings of this film";
  return `${guess.more} more ${guess.more === 1 ? "rating" : "ratings"} needed`;
}

/**
 * The smaller line for a person whose rated films did not all count, or "" when they all did.
 * Without it, someone who rates films too little seen to have a usual rating would watch the number above never move.
 */
export function leftOutLine(guess: Extract<SiteGuess, { kind: "few-ratings" }>): string {
  if (guess.leftOut === 0) return "";
  return guess.leftOut === 1
    ? "1 film you rated has too few ratings to count."
    : `${guess.leftOut} films you rated have too few ratings to count.`;
}

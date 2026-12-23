import {
  EVERYONE_MIN_RATINGS,
  GUESS_MIN_RATINGS,
  GUESS_RATINGS_READ,
  RATING_MAX,
  RATING_MIN,
  RATING_STEP,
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

/** What the site says about one film for one person. */
export type SiteGuess =
  | {
      kind: "guess";
      /** The guess, in half stars. */
      value: number;
      usual: UsualRating;
      /** How much the person's own grading moved it, in stars. Below 0 for a tough grader. */
      lift: number;
      /** How many of their ratings that was read from. */
      ratings: number;
    }
  /** The person has rated too few films. `more` is how many more it takes. */
  | { kind: "few-ratings"; more: number }
  /** The film has no usual rating, so there is nothing to start from. */
  | { kind: "no-usual" };

/** What the guess is made from. The nudge from people with similar taste (layer 3) will be one more field here. */
export type GuessInput = {
  /** The usual rating of the film being guessed. */
  usual: UsualRating | null;
  /** The films the person has rated, apart from this one. */
  rated: RatedFilm[];
};

/**
 * THE GUESS. Every screen that states what the site expects a person to give a film asks here,
 * with made-up films and with real ones alike.
 */
export function siteGuess({ usual, rated }: GuessInput): SiteGuess {
  if (!usual) return { kind: "no-usual" };
  if (rated.length < GUESS_MIN_RATINGS) return { kind: "few-ratings", more: GUESS_MIN_RATINGS - rated.length };

  const lift = personLiftFrom(rated.map((film) => film.rating - film.usual));
  return { kind: "guess", value: toHalfStars(guessFromUsual(usual.value, lift)), usual, lift, ratings: rated.length };
}

/** The nearest rating a person could give: 3.74 is 3.5, and 3.75 is 4. */
export function toHalfStars(stars: number): number {
  const rounded = Math.round(stars / RATING_STEP) * RATING_STEP;
  return Math.min(Math.max(rounded, RATING_MIN), RATING_MAX);
}

/** A film the person rated, by what names it. */
export type RatedLogFilm = { film: FilmRef; rating: number };

/**
 * The films a person's toughness is read from: each film once with the rating that counts for it
 * (see yourRating), newest first, at most GUESS_RATINGS_READ of them, and never the film being guessed.
 */
export function ratedFilms(logs: MyLog[], except: FilmRef): RatedLogFilm[] {
  const exceptKey = filmKeyOf(except);
  const byFilm = new Map<string, MyLog[]>();
  for (const log of [...logs].sort(newestFirst)) {
    const key = filmKeyOf(log.film);
    if (log.rating === undefined || key === exceptKey || log.film.filmId === except.filmId) continue;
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

/** A lift smaller than this shows as 0.0, so the line says the person grades level with everyone. */
const LEVEL_WITHIN = 0.05;

/** One plain line under a guess, saying what it is made from. */
export function guessLine(guess: Extract<SiteGuess, { kind: "guess" }>): string {
  const usual = formatScore(guess.usual.value);
  const start = guess.usual.from === "everyone" ? `The Everyone score is ${usual}.` : `TMDB’s average is ${usual} stars.`;
  const yours = guess.ratings === GUESS_RATINGS_READ ? `Your newest ${guess.ratings} ratings` : `Your ${guess.ratings} ratings`;

  if (Math.abs(guess.lift) < LEVEL_WITHIN) return `${start} ${yours} run level with what those films usually get.`;
  const [side, moves] = guess.lift < 0 ? ["lower", "takes off"] : ["higher", "adds"];
  return `${start} ${yours} run ${side} than those films usually get, which ${moves} ${formatScore(Math.abs(guess.lift))}.`;
}

/** What stands where the guess would be, when there is none. Short, because it is set as large as a score. */
export function noGuessLine(guess: Exclude<SiteGuess, { kind: "guess" }>): string {
  if (guess.kind === "no-usual") return "Too few ratings of this film";
  return `${guess.more} more ${guess.more === 1 ? "rating" : "ratings"} needed`;
}

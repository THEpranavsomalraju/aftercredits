import {
  RATING_MAX,
  RATING_MIN,
  TASTE_READ_HIGHEST_LOOKED_UP,
  TASTE_READ_LOOKUP_MAX,
  TASTE_READ_LOWEST_LOOKED_UP,
  TASTE_READ_MIN_GAP,
  TASTE_READ_MIN_RATED,
  TASTE_READ_MIN_VOTES,
  TASTE_READ_POSTERS,
  TMDB_VOTE_MAX,
} from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { ParsedExport } from "@/lib/letterboxd/parse";

// The short read of a person's taste, shown on the film history page. Everything here is a
// plain function. What comes from the export alone (the order of the films, the sentences
// on how the person rates) needs nothing else. The posters and public averages are looked
// up by lib/import/taste-actions.ts and handed to findSplits.

/** One film from the export, with what the read needs of it. */
export type ReadFilm = {
  title: string;
  /** Null when the export has no year for the film. */
  year: number | null;
  /** Null when the person watched it without rating it. */
  rating: number | null;
  /** The last day the person recorded watching it, "YYYY-MM-DD", or "" when the export has no date for it. */
  lastWatched: string;
};

/** A film the person rated. */
export type RatedFilm = ReadFilm & { rating: number };

/** What the lookup found for one film. */
export type FoundFilm = {
  /** The full address of the poster image, when TMDB has one. */
  poster?: string;
  /** TMDB's public average in stars out of RATING_MAX, to one decimal place, with the votes behind it. Left out when TMDB has none. */
  average?: number;
  votes?: number;
};

/** One film where the person is far from the public average. */
export type Split = {
  film: RatedFilm;
  poster?: string;
  /** The public average, out of RATING_MAX. */
  average: number;
  votes: number;
  /** How far the person's rating is from the average, in stars. Never negative. */
  gap: number;
};

export type Splits = {
  /** The film rated furthest above the public average. Left out when nothing qualifies. */
  above?: Split;
  /** The film rated furthest below it. */
  below?: Split;
};

/** The name a film goes by in the read: its title and year, lowercased. The export keeps one film per name. */
export function readKey(film: { title: string; year: number | null }): string {
  return `${film.title.toLowerCase()}|${film.year ?? ""}`;
}

/** Every film in the export with the last day it was watched. */
export function readFilms(parsed: Pick<ParsedExport, "films" | "diary">): ReadFilm[] {
  const lastWatched = new Map<string, string>();
  for (const entry of parsed.diary) {
    const key = readKey(entry);
    if (entry.watchedOn > (lastWatched.get(key) ?? "")) lastWatched.set(key, entry.watchedOn);
  }
  return parsed.films.map((film) => ({
    title: film.title,
    year: film.year,
    rating: film.rating,
    lastWatched: lastWatched.get(readKey(film)) ?? "",
  }));
}

function isRated(film: ReadFilm): film is RatedFilm {
  return film.rating !== null;
}

/** Newest watch first. A film with no watch date comes after every film that has one. */
function newestFirst(a: ReadFilm, b: ReadFilm): number {
  return b.lastWatched.localeCompare(a.lastWatched);
}

/** The rated films, highest rating first. Of films with the same rating, the one watched most recently comes first. */
export function highestRated(films: ReadFilm[]): RatedFilm[] {
  return films.filter(isRated).sort((a, b) => b.rating - a.rating || newestFirst(a, b));
}

/** The rated films, lowest rating first. Of films with the same rating, the one watched most recently comes first. */
export function lowestRated(films: ReadFilm[]): RatedFilm[] {
  return films.filter(isRated).sort((a, b) => a.rating - b.rating || newestFirst(a, b));
}

/** True when the person rated enough films for the read to say how they rate and where they split. */
export function hasEnoughRatings(films: ReadFilm[]): boolean {
  return films.filter(isRated).length >= TASTE_READ_MIN_RATED;
}

/**
 * The films the poster row is chosen from, best first: the highest rated. A person who rated
 * nothing gets the films they watched most recently instead, so the page still opens on their
 * own posters. There are more of these than the row holds (see posterRow).
 */
export function rowCandidates(films: ReadFilm[]): ReadFilm[] {
  const rated = highestRated(films);
  const best = rated.length > 0 ? rated : [...films].sort(newestFirst);
  return best.slice(0, TASTE_READ_HIGHEST_LOOKED_UP);
}

/**
 * The films in the poster row. Films with a poster come first, in the order of rowCandidates,
 * and a film without one is only used when there are not enough posters to fill the row. So one
 * film TMDB does not have never leaves a blank tile among a person's favourites.
 */
export function posterRow(films: ReadFilm[], found: ReadonlyMap<string, FoundFilm>): ReadFilm[] {
  const candidates = rowCandidates(films);
  const hasPoster = (film: ReadFilm) => found.get(readKey(film))?.poster !== undefined;
  return [...candidates.filter(hasPoster), ...candidates.filter((film) => !hasPoster(film))].slice(0, TASTE_READ_POSTERS);
}

/**
 * The rated films the splits are looked for among: the highest rated, then the lowest.
 * Empty when the person rated too few films for a split to mean anything.
 */
export function splitPool(films: ReadFilm[]): RatedFilm[] {
  if (!hasEnoughRatings(films)) return [];
  return [...highestRated(films).slice(0, TASTE_READ_HIGHEST_LOOKED_UP), ...lowestRated(films).slice(0, TASTE_READ_LOWEST_LOOKED_UP)];
}

/**
 * The films to look up, each once: the ones the poster row is chosen from, and the ones the
 * splits are looked for among. Never more than TASTE_READ_LOOKUP_MAX, which the server checks again.
 */
export function filmsToLookUp(films: ReadFilm[]): ReadFilm[] {
  const once = new Map<string, ReadFilm>();
  for (const film of [...rowCandidates(films), ...splitPool(films)]) {
    if (!once.has(readKey(film))) once.set(readKey(film), film);
  }
  return [...once.values()].slice(0, TASTE_READ_LOOKUP_MAX);
}

/** TMDB's average out of ten as stars out of RATING_MAX, to the one decimal place it is shown with. */
export function toStarAverage(voteAverage: number): number {
  return Math.round((voteAverage / TMDB_VOTE_MAX) * RATING_MAX * 10) / 10;
}

/**
 * The two films where the person is furthest from the public average: one above it, one below.
 *
 * A film counts only when TMDB has at least TASTE_READ_MIN_VOTES votes for it, and only when the
 * person is at least TASTE_READ_MIN_GAP stars away. The gap is measured from the average as it is
 * shown, to one decimal place, so the two numbers on the page explain the choice. Of two films
 * equally far, the one given first wins. A side where nothing counts is left out.
 */
export function findSplits(films: RatedFilm[], found: ReadonlyMap<string, FoundFilm>): Splits {
  const splits: Splits = {};
  for (const film of films) {
    const match = found.get(readKey(film));
    if (match?.average === undefined || match.votes === undefined || match.votes < TASTE_READ_MIN_VOTES) continue;

    // Both numbers have one decimal place at most. Rounding takes out the stray digits of subtracting them.
    const difference = Math.round((film.rating - match.average) * 10) / 10;
    const gap = Math.abs(difference);
    if (gap < TASTE_READ_MIN_GAP) continue;

    const side = difference > 0 ? "above" : "below";
    if (splits[side] && splits[side].gap >= gap) continue;
    splits[side] = { film, average: match.average, votes: match.votes, gap, ...(match.poster && { poster: match.poster }) };
  }
  return splits;
}

/** A rating in words for a sentence: "half a star", "1 star", "3.5 stars". */
export function starsInWords(rating: number): string {
  if (rating === 0.5) return "half a star";
  return rating === 1 ? "1 star" : `${rating} stars`;
}

/**
 * How the person rates, in one or two plain sentences made from the export alone: how much of
 * the scale they use and the rating they give most often, then their highest rating, how many
 * films have it and the latest of them. Nothing is said for a person with fewer than
 * TASTE_READ_MIN_RATED rated films.
 *
 * When two ratings are given equally often both are named. With three or more, none stands out
 * and none is named.
 */
export function ratingSentences(films: ReadFilm[]): string[] {
  const rated = highestRated(films);
  if (rated.length < TASTE_READ_MIN_RATED) return [];

  const counts = new Map<number, number>();
  for (const film of rated) counts.set(film.rating, (counts.get(film.rating) ?? 0) + 1);
  const most = Math.max(...counts.values());
  // Lowest first, so two ratings read in order: "3.5 and 4 stars".
  const mostGiven = [...counts.keys()].filter((rating) => counts.get(rating) === most).sort((a, b) => a - b);

  const highest = rated[0].rating;
  const lowest = rated[rated.length - 1].rating;
  const total = rated.length;

  let range: string;
  if (lowest === RATING_MIN && highest === RATING_MAX) range = "Your ratings run the whole scale";
  else if (lowest === RATING_MIN) range = `Your ratings go as low as ${starsInWords(lowest)}`;
  else range = `You have never rated a film below ${starsInWords(lowest)}`;

  let often = "";
  if (mostGiven.length === 1) {
    often = `, and you give ${starsInWords(mostGiven[0])} most often: ${formatCount(most)} of your ${formatCount(total)} ratings`;
  } else if (mostGiven.length === 2) {
    often = `, and you give ${mostGiven[0]} and ${starsInWords(mostGiven[1])} most often, ${formatCount(most)} times each`;
  }

  const atHighest = counts.get(highest) ?? 0;
  const share = Math.round(total / atHighest);
  const name = highest === RATING_MAX ? starsInWords(highest) : `${starsInWords(highest)}, not ${RATING_MAX}`;
  const howMany = atHighest === 1 ? "1 film" : `${formatCount(atHighest)} films`;
  // "About 1 in 1" says nothing, so the share is left out when most films have the highest rating.
  const howRare = share >= 2 ? `, about 1 in ${formatCount(share)}` : "";
  const latest = atHighest === 1 ? `: ${rated[0].title}` : `, most recently ${rated[0].title}`;

  // A title that ends a sentence itself, like "Mamma Mia!", gets no full stop after it.
  const end = /[.!?]$/.test(rated[0].title) ? "" : ".";

  return [`${range}${often}.`, `Your highest rating is ${name}, given to ${howMany}${howRare}${latest}${end}`];
}

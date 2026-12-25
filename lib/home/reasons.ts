import { capital, word } from "@/lib/card/words";
import { PERSONAL_LIKED_MIN_RATING } from "@/lib/config";
import { countryAfterFrom } from "@/lib/films/country";
import { formatCount } from "@/lib/format";

// The line beside each layer of a person's own home page (#345): what in their log the layer is drawn from.
//
// Every line is a fixed sentence with names and numbers from the log, so it is true of the log or it is not
// written. Nothing here is generated prose, and nothing predicts what a person will think of a film.
// Each is read by a visitor, so each follows docs/VOICE.md.

/** A film of the person's log that a layer is drawn from: its title and the rating they gave it. */
export type Seed = { title: string; rating: number };

/** A rating as it is said without its unit: "five", "four and a half", "half". */
function bare(rating: number): string {
  const whole = Math.floor(rating);
  if (Number.isInteger(rating)) return word(rating);
  return whole === 0 ? "half" : `${word(whole)} and a half`;
}

/** A rating in words: "five stars", "four and a half stars", "one star", "half a star". */
export function starsInWords(rating: number): string {
  if (rating === 0.5) return "half a star";
  return `${bare(rating)} ${rating === 1 ? "star" : "stars"}`;
}

/**
 * The films a line names, of the films a layer is drawn from. `free` are the ones no layer higher up the page
 * has named, in the same order. With every film free it is the one film, both of two, or the first of more.
 * Once a layer above has named one of them, it is the first that is free, and the line counts the rest.
 */
export function seedsNamed<Film extends Seed>(seeds: readonly Film[], free: readonly Film[] = seeds): Film[] {
  if (free.length < seeds.length) return free.slice(0, 1);
  return seeds.length === 2 ? [...seeds] : seeds.slice(0, 1);
}

/**
 * Why a director or a cinematographer has a layer: the films of theirs the person rated, the highest rated first
 * (the order peopleWithEvidence in lib/home/personal.ts gives). It names the films seedsNamed gives, so a film
 * a layer higher up the page named is counted here and not named again. `free` must hold at least one film.
 *
 * - One film: "You gave Parasite five stars."
 * - Two at one rating: "You gave Parasite and Mother five stars each."
 * - Two: "You gave Parasite five stars and Memories of Murder four and a half."
 * - More: "You gave Parasite five stars, and two more four or above."
 * - Two, one of them named above: "You gave Mother four stars, and one more four or above."
 */
export function ratedReason(seeds: readonly Seed[], free: readonly Seed[] = seeds): string {
  const [first, second] = seedsNamed(seeds, free);
  if (seeds.length === 1) return `You gave ${first.title} ${starsInWords(first.rating)}.`;
  if (second) {
    if (first.rating === second.rating) return `You gave ${first.title} and ${second.title} ${starsInWords(first.rating)} each.`;
    return `You gave ${first.title} ${starsInWords(first.rating)} and ${second.title} ${bare(second.rating)}.`;
  }
  return `You gave ${first.title} ${starsInWords(first.rating)}, and ${word(seeds.length - 1)} more ${bare(PERSONAL_LIKED_MIN_RATING)} or above.`;
}

/** The years a person watches most: the first and the last of them, how many of their films are from them, and how many films they have. */
export type YearsSpan = { from: number; to: number; films: number; of: number };

/** "2000 to 2003", or "2001" for a single year. */
export function yearsHeading({ from, to }: Pick<YearsSpan, "from" | "to">): string {
  return from === to ? String(from) : `${from} to ${to}`;
}

/**
 * "Five of your twelve films are from these four years.", "Three of your ten films are from 2001.", and
 * "All ten of your films are from these two years." Thirteen and up are figures.
 */
export function yearsReason({ from, to, films, of }: YearsSpan): string {
  const where = from === to ? String(from) : `these ${word(to - from + 1)} years`;
  if (films === of) return `All ${word(of)} of your films are from ${where}.`;
  return `${capital(word(films))} of your ${word(of)} films are from ${where}.`;
}

/** The country a person's log leans to: its name as a sentence says it, how many of their films are from it, and how many films they have. */
export type CountryCount = { name: string; films: number; of: number };

/** "From South Korea", "From the United Kingdom". */
export function countryHeading(name: string): string {
  return `From ${countryAfterFrom(name)}`;
}

/** "Four of your twelve films are from South Korea." and "All ten of your films are from Japan." Thirteen and up are figures. */
export function countryReason({ name, films, of }: CountryCount): string {
  const where = countryAfterFrom(name);
  if (films === of) return `All ${word(of)} of your films are from ${where}.`;
  return `${capital(word(films))} of your ${word(of)} films are from ${where}.`;
}

/** "One left, Céline Sciamma". */
export function oneLeftHeading(director: string): string {
  return `One left, ${director}`;
}

/**
 * Why one film of a director is put forward: the person has logged every other feature of theirs.
 * `logged` and `features` count features. `alone` is the one feature they logged, when it is the only one.
 *
 * - "You’ve logged four of the five features."
 * - "You gave Past Lives five stars, and this is the only other feature."
 */
export function oneLeftReason({ logged, features, alone }: { logged: number; features: number; alone?: Seed }): string {
  if (alone) return `You gave ${alone.title} ${starsInWords(alone.rating)}, and this is the only other feature.`;
  return `You’ve logged ${word(logged)} of the ${word(features)} features.`;
}

/** "Nothing you’ve logged is from before 1994." */
export function olderReason(earliest: number): string {
  return `Nothing you’ve logged is from before ${earliest}.`;
}

/** "4 films", beside Want to watch. */
export function wantReason(films: number): string {
  return `${formatCount(films)} ${films === 1 ? "film" : "films"}`;
}

/** The heading over the carousel while it shows the list kept by hand: "Seven for today", for as many films as it holds that day. */
export function forTodayHeading(films: number): string {
  return `${capital(word(films))} for today`;
}

/** Under a film in the carousel of the most watched: "Logged by 12 people". */
export function loggedByLine(people: number): string {
  return `Logged by ${formatCount(people)} ${people === 1 ? "person" : "people"}`;
}

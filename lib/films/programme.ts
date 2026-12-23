import { ANNIVERSARY_YEARS, FILMS_IN_CINEMAS_MAX_AGE_DAYS } from "@/lib/config";
import { DIRECTORS, DOUBLE_BILLS, PLACES, type PoolBill, type PoolDirector, type PoolPlace } from "./programme-pools";

// The Films page's programme: which director, double bill, anniversary and place a day gets.
//
// Everything here is a plain function of the day. There is no random number, no database and nobody choosing:
// the same day gives every visitor the same programme, wherever they are, and a day can be asked about before
// it comes. A day is a day in UTC, so the programme changes at midnight UTC for everyone at once.

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day a moment falls on, as a whole number of days since 1 January 1970, in UTC. */
export function utcDay(moment: Date): number {
  return Math.floor(moment.getTime() / DAY_MS);
}

/** A day as year-month-day in UTC: "2026-12-23". */
export function utcDate(moment: Date): string {
  return moment.toISOString().slice(0, 10);
}

/**
 * A stream of numbers from 0 up to 1 that is always the same for the same seed (the "mulberry32" generator).
 * It only shuffles the order of the days. Nothing secret depends on it.
 */
function numbersFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** The numbers 0 to size - 1 in an order that depends only on the seed. */
function shuffled(size: number, seed: number): number[] {
  const order = Array.from({ length: size }, (_, index) => index);
  const next = numbersFrom(seed);
  for (let last = size - 1; last > 0; last -= 1) {
    const other = Math.floor(next() * (last + 1));
    [order[last], order[other]] = [order[other], order[last]];
  }
  return order;
}

/** The order one trip through a pool goes in. Each pool has its own number, so no two move in step. */
function tripOrder(size: number, trip: number, poolNumber: number): number[] {
  return shuffled(size, Math.imul(poolNumber, 0x9e3779b1) + trip);
}

/**
 * Where in a pool of `size` entries the pick for a day is.
 *
 * The days go through the whole pool in a shuffled order, then through it again in another order, so nothing
 * comes back until everything has had its day. The pick that ends one trip never opens the next one, so no
 * entry has two days running.
 */
export function indexOfDay(size: number, day: number, poolNumber: number): number {
  if (size <= 0) throw new Error("There is nothing to pick from.");
  const trip = Math.floor(day / size);
  const place = day - trip * size;
  const order = tripOrder(size, trip, poolNumber);

  // Only the first two places are ever swapped, so the last place of a trip is always as it was shuffled.
  if (size > 2 && order[0] === tripOrder(size, trip - 1, poolNumber)[size - 1]) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order[place];
}

/** The entry of a pool that a day gets. */
export function pickOfDay<Entry>(pool: readonly Entry[], day: number, poolNumber: number): Entry {
  return pool[indexOfDay(pool.length, day, poolNumber)];
}

// One number for each pool. Changing one changes which day gets which entry of that pool.
const DIRECTOR_POOL = 1;
const BILL_POOL = 2;
const PLACE_POOL = 3;

/** What one day's programme is made of, before any film is fetched. */
export type Programme = {
  /** The day itself, as year-month-day in UTC. */
  date: string;
  director: PoolDirector;
  bill: PoolBill;
  place: PoolPlace;
  /** `year` is the year that is `years` years before the day's own. */
  anniversary: { years: (typeof ANNIVERSARY_YEARS)[number]; year: number };
};

/** The programme for the day a moment falls on. */
export function programmeFor(moment: Date): Programme {
  const day = utcDay(moment);
  // Four choices are too few to shuffle: the same one would come up every other day. They take turns in order.
  const years = ANNIVERSARY_YEARS[((day % ANNIVERSARY_YEARS.length) + ANNIVERSARY_YEARS.length) % ANNIVERSARY_YEARS.length];
  return {
    date: utcDate(moment),
    director: pickOfDay(DIRECTORS, day, DIRECTOR_POOL),
    bill: pickOfDay(DOUBLE_BILLS, day, BILL_POOL),
    place: pickOfDay(PLACES, day, PLACE_POOL),
    anniversary: { years, year: moment.getUTCFullYear() - years },
  };
}

/** The day that is this many days before a year-month-day date, as year-month-day. */
function daysBefore(date: string, days: number): string {
  return utcDate(new Date(Date.parse(`${date}T00:00:00Z`) - days * DAY_MS));
}

/**
 * True when a film on TMDB's "now playing" list is one to show under "In cinemas". `released` is the day the
 * film first came out anywhere and `today` is the day it is now, both as year-month-day.
 *
 * TMDB's list reaches a week or so ahead, and holds old films that are back in cinemas. A film that is not
 * out yet is not showing, and one older than FILMS_IN_CINEMAS_MAX_AGE_DAYS is left out too (see lib/config.ts).
 */
export function isShowingNow(released: string, today: string): boolean {
  return released <= today && released >= daysBefore(today, FILMS_IN_CINEMAS_MAX_AGE_DAYS);
}

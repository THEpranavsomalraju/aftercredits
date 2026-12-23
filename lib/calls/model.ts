import { z } from "zod";
import {
  APP_NAME,
  CALL_CLOSE_STARS,
  CALL_FAR_STARS,
  RATING_MAX,
  RATING_MIN,
  RECORD_LAST_FILMS,
  RECORD_MAX,
  RECORD_MIN_GUESSES,
  RECORD_SURPRISE_MIN_STARS,
  TASTE_SCORE_SHOWN,
} from "@/lib/config";
import { formatRating, formatScore } from "@/lib/format";
import { filmKeyOf, logFilmSchema, newestFirst, yourRating, type FilmRef, type LogFilm, type MyLog } from "@/lib/logs/mine";
import { isValidRating } from "@/lib/reviews";

// On the record: what the site guessed a person would give a film, kept beside what they gave.
//
// An entry is made in one of two ways. When a film gets a rating and the site had a guess for
// it, the guess is kept with the rating: nobody has to do anything. Or the person makes a call
// before watching, the rating they expect to give, and the site's guess is frozen beside it
// until the film is rated. Either way a guess is written once and never worked out again.
//
// Everything here is a plain function of what it is given. Nothing reads the clock or the
// browser: `now` is always passed in.
//
// While the Your taste score is hidden (TASTE_SCORE_SHOWN) the lines below leave the site's side
// out: a call is set beside the rating the person gave, and nothing is said of a guess. Each takes
// `withSite` so both ways can be tested.

const ratingSchema = z.number().refine(isValidRating);

/** The site's guess as it stood when it was kept. */
const frozenGuessSchema = z.object({
  /** The guess, in stars to one decimal, like the Everyone score. */
  value: z.number().min(RATING_MIN).max(RATING_MAX),
  /** The film's usual rating that day, in stars, and whose number it was. */
  usual: z.number().min(RATING_MIN).max(RATING_MAX),
  from: z.enum(["everyone", "tmdb"]),
});

export type FrozenGuess = z.infer<typeof frozenGuessSchema>;

/** One entry as the browser keeps it. A film has at most one. */
export const entrySchema = z
  .object({
    /** The little of the film a row needs, the same as a log carries. */
    film: logFilmSchema,
    /** The site's guess. Missing only on a call made while the site had none. */
    site: frozenGuessSchema.optional(),
    /** The person's own call: the rating they expected to give. Missing when they made none. */
    mine: ratingSchema.optional(),
    /** When the guess was kept or the call first made, as a full date and time. Changing a call does not change it. */
    madeAt: z.iso.datetime(),
    /** Set once, when the film gets a rating. A settled entry never changes again. */
    settled: z.object({ gave: ratingSchema, at: z.iso.datetime() }).optional(),
  })
  // An entry is a call, or a guess with the rating that answered it. Anything else says nothing.
  .refine((entry) => entry.mine !== undefined || (entry.site !== undefined && entry.settled !== undefined));

export type Entry = z.infer<typeof entrySchema>;
export type Settled = { settled: NonNullable<Entry["settled"]> };
/** An entry the person made a call on. */
export type Call = Entry & { mine: number };
/** An entry with both a guess and the rating that answered it: the ones the site's record is made of. */
export type Answered = Entry & Settled & { site: FrozenGuess };

/** The record before anything is known: on the server, and in a browser that has kept nothing. */
export const NO_ENTRIES: Entry[] = [];

/**
 * Reads the record as the browser kept it. Never throws: text that is not a list gives nothing,
 * an entry that is not one is dropped on its own, and no film is there twice.
 */
export function parseRecord(text: string): Entry[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return NO_ENTRIES;
  }
  if (!Array.isArray(stored)) return NO_ENTRIES;

  const entries: Entry[] = [];
  const films = new Set<string>();
  for (const one of stored) {
    const parsed = entrySchema.safeParse(one);
    if (!parsed.success || films.has(filmKeyOf(parsed.data.film))) continue;
    films.add(filmKeyOf(parsed.data.film));
    entries.push(parsed.data);
  }
  return entries.length === 0 ? NO_ENTRIES : entries.slice(0, RECORD_MAX);
}

/** The entry on one film, if there is one. */
export function findEntry(entries: Entry[], film: FilmRef): Entry | undefined {
  const key = filmKeyOf(film);
  return entries.find((entry) => filmKeyOf(entry.film) === key || entry.film.filmId === film.filmId);
}

export function isSettled<E extends Entry>(entry: E): entry is E & Settled {
  return entry.settled !== undefined;
}

export function isCall(entry: Entry): entry is Call {
  return entry.mine !== undefined;
}

function isAnswered(entry: Entry): entry is Answered {
  return entry.site !== undefined && isSettled(entry);
}

/**
 * The record with room for one more entry: the oldest settled entry is dropped when it is full.
 * Null when it is full of open calls, which are never dropped.
 */
function withRoom(entries: Entry[]): Entry[] | null {
  if (entries.length < RECORD_MAX) return entries;
  const oldest = entries.filter(isSettled).sort((a, b) => a.settled.at.localeCompare(b.settled.at))[0];
  return oldest ? entries.filter((entry) => entry !== oldest) : null;
}

/** True when no call can be made: the record is full, and all of it is open calls. */
export function isRecordFull(entries: Entry[]): boolean {
  return withRoom(entries) === null;
}

/**
 * Makes a call on a film, or changes the one already there.
 *
 * `site` is the site's guess right now, or null when it has none. It is frozen only when the
 * call is first made: changing a call keeps the guess and the day it already has. A film that
 * already has a rating on record takes no call, and neither does a full record. Both give the same list back.
 */
export function placeCall(entries: Entry[], film: LogFilm, mine: number, site: FrozenGuess | null, now: string): Entry[] {
  const existing = findEntry(entries, film);
  if (existing) {
    if (isSettled(existing) || existing.mine === mine) return entries;
    return entries.map((entry) => (entry === existing ? { ...entry, mine } : entry));
  }
  const room = withRoom(entries);
  if (!room) return entries;
  return [{ film, mine, ...(site && { site }), madeAt: now }, ...room];
}

/** Takes back the call on a film. A settled entry stays: the same list is given back. */
export function takeBackCall(entries: Entry[], film: FilmRef): Entry[] {
  const existing = findEntry(entries, film);
  if (!existing || isSettled(existing)) return entries;
  return entries.filter((entry) => entry !== existing);
}

/**
 * Settles the open call on a film with the rating the person gave it. With no open call on
 * the film, the same list is given back.
 */
export function settleCall(entries: Entry[], film: FilmRef, gave: number, now: string): Entry[] {
  const existing = findEntry(entries, film);
  if (!existing || isSettled(existing)) return entries;
  return entries.map((entry) => (entry === existing ? { ...entry, settled: { gave, at: now } } : entry));
}

/**
 * Settles every open call whose film now has a rating in the person's own logs, however the
 * rating got there: the log window, a file, or anything later. The rating is the one that
 * counts for the film (see yourRating). With nothing to settle, the same list is given back.
 */
export function settleFromLogs(entries: Entry[], logs: MyLog[], now: string): Entry[] {
  const open = entries.filter((entry) => !isSettled(entry));
  if (open.length === 0 || logs.length === 0) return entries;

  // One pass over the logs, keeping only the rated ones of a film with an open call.
  const keys = new Set(open.map((entry) => filmKeyOf(entry.film)));
  const ids = new Set(open.map((entry) => entry.film.filmId));
  const rated = logs.filter((log) => log.rating !== undefined && (keys.has(filmKeyOf(log.film)) || ids.has(log.film.filmId)));
  if (rated.length === 0) return entries;

  let settled = entries;
  for (const call of open) {
    const key = filmKeyOf(call.film);
    const ofFilm = rated.filter((log) => filmKeyOf(log.film) === key || log.film.filmId === call.film.filmId).sort(newestFirst);
    const gave = yourRating(ofFilm);
    if (gave !== null) settled = settleCall(settled, call.film, gave, now);
  }
  return settled;
}

/** A film that has just been given its first rating, and the rating. */
export type NewRating = { film: LogFilm; gave: number };

/**
 * The films rated on this site between two states of the person's logs: a film with no rating
 * before and one now, where the rating was made here.
 *
 * A rating that came in a file is left out on purpose. A file brings years of ratings at
 * once, and the site made no guess before any of them, so there is nothing honest to keep.
 */
export function newlyRatedHere(before: MyLog[], after: MyLog[]): NewRating[] {
  // A film a file already rated is not new, whichever of its two names the file knew it by.
  const ratedBefore = new Set<string>();
  for (const log of before) {
    if (log.rating !== undefined) ratedBefore.add(filmKeyOf(log.film)).add(log.film.filmId);
  }

  const found = new Map<string, NewRating>();
  for (const log of [...after].sort(newestFirst)) {
    const key = filmKeyOf(log.film);
    if (log.rating === undefined || ratedBefore.has(key) || ratedBefore.has(log.film.filmId)) continue;
    // The film's rating came in a file in this same step, so no log of it counts as rated here.
    if (log.importId !== undefined) ratedBefore.add(key).add(log.film.filmId);
    else if (!found.has(key)) found.set(key, { film: log.film, gave: log.rating });
  }
  return [...found.values()].filter(({ film }) => !ratedBefore.has(filmKeyOf(film)) && !ratedBefore.has(film.filmId));
}

/**
 * Keeps the site's guess for a film beside the rating the person just gave it. A film that
 * already has an entry keeps the one it has: its guess was frozen earlier, or it is settled.
 */
export function recordGuess(entries: Entry[], film: LogFilm, site: FrozenGuess, gave: number, now: string): Entry[] {
  if (findEntry(entries, film)) return entries;
  const room = withRoom(entries);
  if (!room) return entries;
  return [{ film, site, madeAt: now, settled: { gave, at: now } }, ...room];
}

/**
 * How far a guess was from the rating given, in tenths of a star, as a whole number. The site
 * guesses to one decimal, and whole numbers compare and add up exactly where 4.3 - 4 does not.
 */
function tenthsOff(guess: number, gave: number): number {
  return Math.round(Math.abs(guess - gave) * 10);
}

/** How far a guess was from the rating given, in stars. */
export function missOf(guess: number, gave: number): number {
  return tenthsOff(guess, gave) / 10;
}

const newestSettledFirst = (a: Settled & Entry, b: Settled & Entry) =>
  b.settled.at.localeCompare(a.settled.at) || a.film.title.localeCompare(b.film.title);

/** How far off the site has been lately. */
export type Accuracy = {
  /** How many films it is over: the newest answered guesses, at most RECORD_LAST_FILMS. */
  films: number;
  /** The site's average miss over those films, in stars. Null with no films. */
  averageMiss: number | null;
};

export function accuracyOf(entries: Entry[]): Accuracy {
  const last = entries.filter(isAnswered).sort(newestSettledFirst).slice(0, RECORD_LAST_FILMS);
  if (last.length === 0) return { films: 0, averageMiss: null };
  const tenths = last.reduce((total, entry) => total + tenthsOff(entry.site.value, entry.settled.gave), 0);
  return { films: last.length, averageMiss: tenths / last.length / 10 };
}

/**
 * "Off by 0.4 stars on average over your last 60 films." The one fact that says how far the
 * guess can be trusted. "" until there are RECORD_MIN_GUESSES films behind it.
 */
export function accuracyLine({ films, averageMiss }: Accuracy): string {
  if (averageMiss === null || films < RECORD_MIN_GUESSES) return "";
  const over = films === RECORD_LAST_FILMS ? `your last ${films} films` : `${films} films`;
  return `Off by ${formatScore(averageMiss)} stars on average over ${over}.`;
}

/**
 * The films where the rating was furthest from the guess, at most `limit` of them: first the
 * ones the person liked more than expected, the biggest gap first, then the ones they liked
 * less. A gap under RECORD_SURPRISE_MIN_STARS is no surprise. Equal gaps go newest first.
 */
export function surprisesOf(entries: Entry[], limit: number): Answered[] {
  const gap = (entry: Answered) => tenthsOff(entry.site.value, entry.settled.gave);
  const furthest = entries
    .filter(isAnswered)
    .filter((entry) => gap(entry) >= RECORD_SURPRISE_MIN_STARS * 10)
    .sort((a, b) => gap(b) - gap(a) || newestSettledFirst(a, b))
    .slice(0, limit);

  const likedMore = furthest.filter((entry) => entry.settled.gave > entry.site.value);
  const likedLess = furthest.filter((entry) => entry.settled.gave < entry.site.value);
  return [...likedMore, ...likedLess];
}

export type Closer = "site" | "you" | "tie";

/**
 * Who was closer to the rating the person gave: the smaller distance from it, above or below. Equal distance is a tie.
 * Null for a call the site made no guess on, and for an entry with no call.
 */
export function closerOf(entry: Entry & Settled): Closer | null {
  if (!entry.site || entry.mine === undefined) return null;
  const site = tenthsOff(entry.site.value, entry.settled.gave);
  const you = tenthsOff(entry.mine, entry.settled.gave);
  return site === you ? "tie" : site < you ? "site" : "you";
}

/** The person's own calls, as the profile shows them. */
export type Calls = {
  /** How many settled calls each was closer on, and how many were at the same distance. */
  site: number;
  you: number;
  ties: number;
  /** Every call, open ones first, then settled ones, each newest first. */
  calls: Call[];
};

export function callsOf(entries: Entry[]): Calls {
  const calls = entries.filter(isCall);
  const open = calls.filter((call) => !isSettled(call)).sort((a, b) => b.madeAt.localeCompare(a.madeAt));
  const settled = calls.filter(isSettled).sort(newestSettledFirst);

  const counts = { site: 0, you: 0, ties: 0 };
  for (const call of settled) {
    const closer = closerOf(call);
    if (closer !== null) counts[closer === "tie" ? "ties" : closer] += 1;
  }
  return { ...counts, calls: [...open, ...settled] };
}

/** "Closer: Halation 7, you 5, 2 ties". "" when no call has been answered by a rating and a guess. */
export function closerCountLine(calls: Pick<Calls, "site" | "you" | "ties">): string {
  if (calls.site + calls.you + calls.ties === 0) return "";
  return `Closer: ${APP_NAME} ${calls.site}, you ${calls.you}, ${calls.ties} ${calls.ties === 1 ? "tie" : "ties"}`;
}

/** What a call is, on a film's own page, where "Your call" or "Call it" stands beside it. */
export const CALL_IS = "The rating you expect to give, before you watch.";

/** What happens to a call once it is made, in the same place. */
export const CALL_IS_CHECKED = "Checked against your rating when you log the film.";

/**
 * How the record opens: what a call is, said once more because a person may come here before any film page,
 * and what is kept. With the site's side shown it says that its guesses are kept here too.
 */
export function recordOpening(withSite: boolean = TASTE_SCORE_SHOWN): string {
  const callIs = "A call is the rating you expect to give a film, before you watch.";
  return withSite
    ? `${APP_NAME}’s guesses of your ratings are kept here, beside what you gave. ${callIs}`
    : `${callIs} Yours are kept here, beside what you gave.`;
}

/** Who was closer, as a sentence. */
export function closerLine(closer: Closer): string {
  return closer === "tie" ? "A tie." : closer === "site" ? `${APP_NAME} was closer.` : "You were closer.";
}

/**
 * How a call landed, once the film has a rating: one line by how far the rating is from the call, and which way.
 * Every line of it is here. "Called it. 4." when they are the same, and otherwise a few words and the two numbers.
 */
export function callLine(said: number, gave: number): string {
  if (gave === said) return `Called it. ${formatRating(gave)}.`;
  const numbers = `You said ${formatRating(said)}, gave ${formatRating(gave)}.`;
  const out = Math.abs(gave - said);
  if (out <= CALL_CLOSE_STARS) return `Half a star out. ${numbers}`;
  if (gave > said) return `${out >= CALL_FAR_STARS ? "You didn’t see that coming." : "Better than you expected."} ${numbers}`;
  return `${out >= CALL_FAR_STARS ? "That one let you down." : "Not what you hoped."} ${numbers}`;
}

/**
 * The line under a kept guess on the film's own page. The guess is the number above it, so the line does not say it again.
 * With no call: "You gave 4." With a call: "Half a star out. You said 4.5, gave 4. Halation was closer."
 * Without the site's side it is "Half a star out. You said 4.5, gave 4.", and "" for an entry with no call.
 */
export function keptLine(entry: Entry & Settled, withSite: boolean = TASTE_SCORE_SHOWN): string {
  const gave = entry.settled.gave;
  if (!withSite) return entry.mine === undefined ? "" : callLine(entry.mine, gave);
  const closer = closerOf(entry);
  if (entry.mine === undefined) return `You gave ${formatRating(gave)}.`;
  if (closer === null) return `${callLine(entry.mine, gave)} ${APP_NAME} had no guess.`;
  return `${callLine(entry.mine, gave)} ${closerLine(closer)}`;
}

/**
 * One line for a settled entry, in the fewest words that are whole.
 * With no call: "Halation guessed 4.3. You gave 4."
 * With a call: "You gave 4. Halation said 3.6, you said 4.5. Halation was closer."
 * Without the site's side it is how the call landed ("Half a star out. You said 4.5, gave 4."), and "" for an entry with no call.
 */
export function resultLine(entry: Entry & Settled, withSite: boolean = TASTE_SCORE_SHOWN): string {
  if (!withSite) return keptLine(entry, false);
  const gave = formatRating(entry.settled.gave);
  if (entry.mine === undefined) return entry.site ? `${APP_NAME} guessed ${formatScore(entry.site.value)}. You gave ${gave}.` : "";

  const closer = closerOf(entry);
  if (!entry.site || closer === null) return `You gave ${gave}. You said ${formatRating(entry.mine)}. ${APP_NAME} had no guess.`;
  return `You gave ${gave}. ${APP_NAME} said ${formatScore(entry.site.value)}, you said ${formatRating(entry.mine)}. ${closerLine(closer)}`;
}

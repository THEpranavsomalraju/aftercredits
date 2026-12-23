import { z } from "zod";
import { APP_NAME, CALLS_MAX, RATING_MAX, RATING_MIN } from "@/lib/config";
import { formatRating } from "@/lib/format";
import { filmKeyOf, logFilmSchema, type FilmRef, type LogFilm } from "@/lib/logs/mine";
import { isValidRating } from "@/lib/reviews";

// On the record: a call is the rating a person expects to give a film, made before they log it,
// with the site's own guess frozen beside it. Logging the film with a rating settles both.
//
// Everything here is a plain function of what it is given. Nothing reads the clock or the
// browser: `now` is always passed in.

const ratingSchema = z.number().refine(isValidRating);

/** The site's guess as it stood when the call was made. It is never worked out again. */
const frozenGuessSchema = z.object({
  /** The guess, in half stars. */
  value: ratingSchema,
  /** The film's usual rating that day, in stars, and whose number it was. */
  usual: z.number().min(RATING_MIN).max(RATING_MAX),
  from: z.enum(["everyone", "tmdb"]),
});

export type FrozenGuess = z.infer<typeof frozenGuessSchema>;

/** One call as the browser keeps it. A film has at most one. */
export const callSchema = z.object({
  /** The little of the film a row needs, the same as a log carries. */
  film: logFilmSchema,
  /** The rating the person expects to give. */
  mine: ratingSchema,
  /** Missing when the site had no guess that day. Such a call is listed and never scored. */
  site: frozenGuessSchema.optional(),
  /** When the call was first made, as a full date and time. Changing the call does not change it. */
  madeAt: z.iso.datetime(),
  /** Set once, when the person logs the film with a rating. A settled call never changes again. */
  settled: z.object({ gave: ratingSchema, at: z.iso.datetime() }).optional(),
});

export type Call = z.infer<typeof callSchema>;
export type SettledCall = Call & { settled: NonNullable<Call["settled"]> };

/** The record before anything is known: on the server, and in a browser that has made no call. */
export const NO_CALLS: Call[] = [];

/**
 * Reads the calls as the browser kept them. Never throws: text that is not a list gives no
 * calls, an entry that is not a call is dropped on its own, and no film is there twice.
 */
export function parseCalls(text: string): Call[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return NO_CALLS;
  }
  if (!Array.isArray(stored)) return NO_CALLS;

  const calls: Call[] = [];
  const films = new Set<string>();
  for (const entry of stored) {
    const parsed = callSchema.safeParse(entry);
    if (!parsed.success || films.has(filmKeyOf(parsed.data.film))) continue;
    films.add(filmKeyOf(parsed.data.film));
    calls.push(parsed.data);
  }
  return calls.length === 0 ? NO_CALLS : calls.slice(0, CALLS_MAX);
}

/** True when the record holds as many calls as it may. */
export function isRecordFull(calls: Call[]): boolean {
  return calls.length >= CALLS_MAX;
}

/** The call on one film, if there is one. */
export function findCall(calls: Call[], film: FilmRef): Call | undefined {
  const key = filmKeyOf(film);
  return calls.find((call) => filmKeyOf(call.film) === key || call.film.filmId === film.filmId);
}

export function isSettled(call: Call): call is SettledCall {
  return call.settled !== undefined;
}

/**
 * Makes a call on a film, or changes the one already there.
 *
 * `site` is the site's guess right now, or null when it has none. It is frozen only when the
 * call is first made: changing a call keeps the guess and the day it already has. A settled
 * call cannot be changed, and a full record takes no new call. Both give the same list back.
 */
export function placeCall(calls: Call[], film: LogFilm, mine: number, site: FrozenGuess | null, now: string): Call[] {
  const existing = findCall(calls, film);
  if (existing) {
    if (isSettled(existing) || existing.mine === mine) return calls;
    return calls.map((call) => (call === existing ? { ...call, mine } : call));
  }
  if (isRecordFull(calls)) return calls;
  return [{ film, mine, ...(site && { site }), madeAt: now }, ...calls];
}

/** Takes back the call on a film. A settled call stays: the same list is given back. */
export function takeBackCall(calls: Call[], film: FilmRef): Call[] {
  const existing = findCall(calls, film);
  if (!existing || isSettled(existing)) return calls;
  return calls.filter((call) => call !== existing);
}

/**
 * Settles the open call on a film with the rating the person gave it. With no open call on
 * the film, the same list is given back.
 */
export function settleCall(calls: Call[], film: FilmRef, gave: number, now: string): Call[] {
  const existing = findCall(calls, film);
  if (!existing || isSettled(existing)) return calls;
  return calls.map((call) => (call === existing ? { ...call, settled: { gave, at: now } } : call));
}

/** How far a guess was from the rating given, in stars. Half a star is 0.5. */
export function missOf(guess: number, gave: number): number {
  return Math.abs(guess - gave);
}

export type Closer = "site" | "you" | "tie";

/**
 * Who was closer to the rating the person gave. Equal distance is a tie, exact or not.
 * Null for a call the site made no guess on, which is not scored against anyone.
 */
export function closerOf(call: SettledCall): Closer | null {
  if (!call.site) return null;
  const site = missOf(call.site.value, call.settled.gave);
  const you = missOf(call.mine, call.settled.gave);
  return site === you ? "tie" : site < you ? "site" : "you";
}

/** The record as the profile shows it. */
export type CallRecord = {
  /** How many settled calls each was closer on, and how many were ties. */
  site: number;
  you: number;
  ties: number;
  /** The average miss of each, in stars, over the calls that were scored. Null when none has been. */
  siteMiss: number | null;
  yourMiss: number | null;
  /** Every settled call, newest first, scored or not. */
  settled: SettledCall[];
  /** Every open call, newest first. */
  open: Call[];
};

export function recordOf(calls: Call[]): CallRecord {
  const settled = calls.filter(isSettled).sort((a, b) => b.settled.at.localeCompare(a.settled.at));
  const open = calls.filter((call) => !isSettled(call)).sort((a, b) => b.madeAt.localeCompare(a.madeAt));

  const record = { site: 0, you: 0, ties: 0 };
  let siteMisses = 0;
  let yourMisses = 0;
  let scored = 0;
  for (const call of settled) {
    const closer = closerOf(call);
    if (closer === null || !call.site) continue;
    record[closer === "tie" ? "ties" : closer] += 1;
    siteMisses += missOf(call.site.value, call.settled.gave);
    yourMisses += missOf(call.mine, call.settled.gave);
    scored += 1;
  }

  return {
    ...record,
    siteMiss: scored === 0 ? null : siteMisses / scored,
    yourMiss: scored === 0 ? null : yourMisses / scored,
    settled,
    open,
  };
}

/** "Halation 7, you 5, 2 ties": the score between the two. */
export function scoreLine(record: Pick<CallRecord, "site" | "you" | "ties">): string {
  return `${APP_NAME} ${record.site}, you ${record.you}, ${record.ties} ${record.ties === 1 ? "tie" : "ties"}`;
}

/**
 * One line for a settled call: what they gave, what the site said, what they said, and who was closer.
 * "You gave 4. Halation said 3.5, you said 4.5. A tie."
 */
export function settledLine(call: SettledCall): string {
  const gave = `You gave ${formatRating(call.settled.gave)}.`;
  const closer = closerOf(call);
  if (!call.site || closer === null) return `${gave} You said ${formatRating(call.mine)}. ${APP_NAME} had no guess, so it is not scored.`;

  const said = `${APP_NAME} said ${formatRating(call.site.value)}, you said ${formatRating(call.mine)}.`;
  const outcome = closer === "tie" ? "A tie." : closer === "site" ? `${APP_NAME} was closer.` : "You were closer.";
  return `${gave} ${said} ${outcome}`;
}

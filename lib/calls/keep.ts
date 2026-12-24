import { GUESS_MIN_RATINGS, RECORD_WAIT_MS, TASTE_SCORE_SHOWN } from "@/lib/config";
import { filmKeyOf, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { findUsualRatings } from "./actions";
import { gradingFor, gradingStore, ratedSignature, type GradingStore } from "./grading-store";
import { gradingOf, ratedFilms, siteGuess, type Grading, type RatedLogFilm } from "./guess";
import { findEntry, newlyRatedHere, recordGuess, settleFromLogs } from "./model";
import type { Store } from "@/lib/browser-store";
import type { Entry } from "./model";
import { recordStore } from "./store";
import type { FoundUsual } from "./usual";

// Keeping the record in step with the person's log. This is the one part of the record that
// is not a plain function: it reads and writes the stores and asks the server what
// films usually get. The rules it follows are plain functions in ./model.ts and ./guess.ts.

/** Asks the server what films usually get. Passed in by tests. */
export type AskUsual = (films: FilmRef[]) => Promise<FoundUsual[] | null>;

/**
 * How tough a grader the person is, from the films they rated. It asks the server what those
 * films usually get. Null when the server could not be asked. With no rated films nothing is asked.
 */
export async function workOutGrading(rated: RatedLogFilm[], ask: AskUsual = findUsualRatings): Promise<Grading | null> {
  if (rated.length === 0) return gradingOf([]);
  const found = await ask(rated.map(({ film }) => film)).catch(() => null);
  if (found === null) return null;

  const usualOf = new Map(found.map((one) => [one.key, one.usual.value]));
  const counted = rated.flatMap(({ film, rating }) => {
    const usual = usualOf.get(filmKeyOf(film));
    return usual === undefined ? [] : [{ rating, usual }];
  });
  return gradingOf(counted, rated.length - counted.length);
}

/** As much of the record's store as keeping it in step needs. The store every screen uses has more (lib/calls/store.ts). */
export type RecordToKeep = Store<Entry[]> & {
  ready: () => Promise<void>;
  /** Only where the record may be in an account: "failed" is a record the server could not give, and `retry` asks again. */
  status?: () => "loading" | "failed" | "ready";
  retry?: () => void;
};

export type KeepStores = { record: RecordToKeep; grading: GradingStore; ask: AskUsual };

const browserStores: KeepStores = { record: recordStore, grading: gradingStore, ask: findUsualRatings };

/**
 * Brings the record up to date after the person's own logs went from `before` to `after`.
 *
 * 1. Every open call whose film now has a rating is settled, however the rating got there.
 * 2. For each film rated on this site in that step, the site's guess is kept beside the
 *    rating, when it had one. The guess is worked out from the logs as they were BEFORE, so a
 *    film never informs its own guess. A rating from a file gets none (see newlyRatedHere).
 *
 * A film that already has an entry is left alone, so running this twice changes nothing.
 * If the server cannot be asked, the guess is not kept. Nothing is made up later.
 *
 * With `withGuesses` false only step 1 happens: while the Your taste score is hidden the site makes no guess,
 * so it keeps none and asks the server nothing.
 */
export async function bringRecordUpToDate(
  before: MyLog[],
  after: MyLog[],
  now: string,
  stores: KeepStores = browserStores,
  withGuesses: boolean = TASTE_SCORE_SHOWN,
): Promise<void> {
  const { record, grading: gradings, ask } = stores;
  // A record that could not be read a moment ago is asked for once more. When it still cannot be, nothing is
  // settled now: the next change to the log tries again.
  if (record.status?.() === "failed") record.retry?.();
  // The record is read from the account, or from this browser once its sign-in has said who is signed in. How
  // tough a grader the person is stays in the browser, under their id.
  await Promise.all([record.ready(), gradings.ready()]);
  const entries = record.read();
  const settled = settleFromLogs(entries, after, now);
  if (settled !== entries) record.write(settled);
  if (!withGuesses) return;

  const fresh = newlyRatedHere(before, after).filter(({ film }) => !findEntry(settled, film));
  if (fresh.length === 0) return;

  const ratedBefore = ratedFilms(before);
  const grading = gradingFor(gradings.read(), ratedSignature(ratedBefore)) ?? (await workOutGrading(ratedBefore, ask));
  // Under the minimum there is no guess for any film, so the server is not asked about these ones.
  if (!grading || grading.ratings < GUESS_MIN_RATINGS) return;

  const found = await ask(fresh.map(({ film }) => ({ filmId: film.filmId, tmdbId: film.tmdbId }))).catch(() => null);
  if (!found) return;
  const usualOf = new Map(found.map((one) => [one.key, one.usual]));

  // Read again: the questions took a moment, and another tab may have written meanwhile.
  let next = record.read();
  for (const { film, gave } of fresh) {
    const guess = siteGuess({ usual: usualOf.get(filmKeyOf(film)) ?? null, grading });
    if (guess.kind !== "guess") continue;
    next = recordGuess(next, film, { value: guess.value, usual: guess.usual.value, from: guess.usual.from }, gave, now);
  }
  if (next !== record.read()) record.write(next);
}

// The step being worked on, so the log window and the watcher asking about the same step share one answer.
let current: { after: MyLog[]; done: Promise<void> } | null = null;

/** bringRecordUpToDate, once per step: asking again about the same `after` waits for the first answer. */
export function keepRecord(before: MyLog[], after: MyLog[], now: string): Promise<void> {
  if (current?.after === after) return current.done;
  const done = bringRecordUpToDate(before, after, now).catch(() => {});
  current = { after, done };
  return done;
}

/**
 * The same, for the log window, which waits to say how a guess came out. It stops waiting after
 * RECORD_WAIT_MS, so a slow server never holds up a saved log. The record is still brought up to date.
 */
export function keepRecordSoon(before: MyLog[], after: MyLog[], now: string): Promise<void> {
  const gaveUp = new Promise<void>((resolve) => setTimeout(resolve, RECORD_WAIT_MS));
  return Promise.race([keepRecord(before, after, now), gaveUp]);
}

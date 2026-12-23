"use client";

import { useMemo, useRef } from "react";
import { CoveredScore } from "@/components/hide-scores";
import { StarRatingInput } from "@/components/star-rating";
import { guessLine, noGuessLine, type SiteGuess, type UsualRating } from "@/lib/calls/guess";
import { findCall, isRecordFull, isSettled, settledLine, type Call, type FrozenGuess } from "@/lib/calls/model";
import { useCalls } from "@/lib/calls/use-calls";
import { useSiteGuess } from "@/lib/calls/use-site-guess";
import { APP_NAME, CALLS_MAX } from "@/lib/config";
import { formatCount, formatFullDate, formatRating, formatScore } from "@/lib/format";
import type { PickedFilm } from "@/lib/logs/log";
import { logsOfFilm, yourRating, type LogFilm, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import { localDay } from "@/lib/saved/model";

// The same size as the Everyone score beside it, in the film's color.
const numberClass =
  "flex h-[clamp(38px,6vw,58px)] items-center text-[clamp(38px,6vw,58px)] leading-none font-semibold tracking-[-0.03em] text-accent tabular-nums";
const wordsClass = "block max-w-[16ch] text-xl leading-tight text-soft";
const lineShape = "mt-1.5 block max-w-[38ch] text-sm text-pretty";
const lineClass = `${lineShape} text-soft`;
const quietButton =
  "tap-room cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** The little of the film a call keeps, so the record can draw its row. The same as a log keeps. */
function toCallFilm(film: PickedFilm): LogFilm {
  return {
    filmId: film.id,
    title: film.title,
    year: film.year,
    accent: film.accent,
    ...(film.tmdbId !== undefined && { tmdbId: film.tmdbId }),
    ...(film.director && { director: film.director }),
    ...(film.poster && { poster: film.poster }),
  };
}

/** The day a call was made, on the person's own calendar: "22 December 2026". */
function dayOf(madeAt: string): string {
  return formatFullDate(localDay(new Date(madeAt)));
}

type YourTasteProps = {
  film: PickedFilm;
  /** What the film usually gets, or null when it has no usual rating (see usualRatingOf). */
  usual: UsualRating | null;
  /** The stand-in logs (see getStandInLogs). */
  standIn: MyLog[];
};

/**
 * The Your taste score on a film page: the site's guess of the rating this person will give,
 * and the place they make their own call before watching. It is one entry of the scores list.
 *
 * Before the film is logged with a rating it shows the guess and the call. Afterwards it shows
 * how a call came out, and nothing at all when there was none: the person's own rating has
 * taken the guess's place. The logs and calls live in the browser, so this arrives a moment after the page.
 */
export function YourTaste({ film, usual, standIn }: YourTasteProps) {
  const { logs, ready: logsReady } = useMyLogs(standIn);
  const { calls, ready: callsReady, call, takeBack } = useCalls();
  const filmRef = useMemo(() => ({ filmId: film.id, tmdbId: film.tmdbId }), [film.id, film.tmdbId]);
  const ready = logsReady && callsReady;
  const rated = useMemo(() => yourRating(logsOfFilm(logs, filmRef)) !== null, [logs, filmRef]);
  const existing = findCall(calls, filmRef);
  // A rated film gets no guess. A film with a call shows its frozen one, and the guess as it
  // stands now is still kept ready, so taking the call back shows it at once.
  const guess = useSiteGuess(filmRef, usual, ready && !rated ? logs : null);
  const stars = useRef<HTMLDivElement>(null);

  function takeItBack() {
    takeBack(filmRef);
    // The button is gone once pressed, so the keyboard goes back to the stars it sat under.
    stars.current?.querySelector("input")?.focus();
  }

  if (!ready || (rated && !existing)) return null;

  return (
    <div className="min-w-0">
      <dt className="text-sm text-soft">Your taste</dt>
      <dd className="mt-1.5">
        {existing ? (
          <Called call={existing} filmTitle={film.title} />
        ) : (
          guess !== undefined && <Guess guess={guess} filmTitle={film.title} />
        )}

        {existing && isSettled(existing) && <p className={lineShape}>{settledLine(existing)}</p>}

        {/* The stars stay in one place from before a call to after it, so the keyboard keeps its place. */}
        {!rated && (existing || guess) && (
          <div ref={stars} className="mt-4">
            {!existing && isRecordFull(calls) ? (
              <p className={lineClass}>Your record holds {formatCount(CALLS_MAX)} calls, which is the most for now.</p>
            ) : (
              <>
                {/* Room for the ring the stars get from the keyboard. */}
                <p className="mb-1.5 text-sm text-soft">
                  {existing ? "Your call" : "Call it: the rating you expect to give"}
                </p>
                <StarRatingInput
                  name="call"
                  label={`Your call on ${film.title}: the rating you expect to give`}
                  value={existing?.mine ?? null}
                  onChange={(mine) => call(toCallFilm(film), mine, frozen(guess))}
                />
              </>
            )}
          </div>
        )}

        {existing && !isSettled(existing) && (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm text-soft">
            <span role="status">
              You called {formatRating(existing.mine)} on {dayOf(existing.madeAt)}.
            </span>
            <button type="button" onClick={takeItBack} className={quietButton}>
              Take it back
            </button>
          </p>
        )}
      </dd>
    </div>
  );
}

/** The guess as a call keeps it, or null when the site has none to state. */
function frozen(guess: SiteGuess | null | undefined): FrozenGuess | null {
  if (guess?.kind !== "guess") return null;
  return { value: guess.value, usual: guess.usual.value, from: guess.usual.from };
}

/** The site's guess as it stands now, with the line on what it is made from. Words in its place when there is none. */
function Guess({ guess, filmTitle }: { guess: SiteGuess | null; filmTitle: string }) {
  if (guess === null) return <span className={wordsClass}>The guess could not be loaded</span>;
  if (guess.kind !== "guess") return <span className={wordsClass}>{noGuessLine(guess)}</span>;

  return (
    <CoveredScore filmTitle={filmTitle} what={`${APP_NAME}’s guess`}>
      <span className={numberClass}>
        <span className="sr-only">{APP_NAME} guesses you will give it </span>
        {formatScore(guess.value)}
      </span>
      <span className={lineClass}>{guessLine(guess)}</span>
    </CoveredScore>
  );
}

/** The guess frozen beside a call. It reads the same on every later day, whatever the person rates in between. */
function Called({ call, filmTitle }: { call: Call; filmTitle: string }) {
  if (!call.site) {
    return (
      <span className={`${lineClass} mt-0`}>
        {APP_NAME} had no guess when you called it, so this call is not scored.
      </span>
    );
  }

  const number = (
    <span className={numberClass}>
      <span className="sr-only">{APP_NAME} guessed you would give it </span>
      {formatScore(call.site.value)}
    </span>
  );
  // A settled call is about a film the person has rated, and nothing about a rated film is covered.
  if (isSettled(call)) return number;

  return (
    <CoveredScore filmTitle={filmTitle} what={`${APP_NAME}’s guess`}>
      {number}
      <span className={lineClass}>
        {APP_NAME}’s guess, kept from when you called it.
      </span>
    </CoveredScore>
  );
}

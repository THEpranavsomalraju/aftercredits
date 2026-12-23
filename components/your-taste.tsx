"use client";

import { useMemo, useRef, useState } from "react";
import { CoveredScore } from "@/components/hide-scores";
import { StarRatingInput } from "@/components/star-rating";
import { guessLine, leftOutLine, noGuessLine, type SiteGuess, type UsualRating } from "@/lib/calls/guess";
import {
  accuracyLine,
  accuracyOf,
  CALL_IS,
  CALL_IS_CHECKED,
  findEntry,
  isCall,
  isRecordFull,
  isSettled,
  keptLine,
  type Entry,
  type FrozenGuess,
} from "@/lib/calls/model";
import { useRecord } from "@/lib/calls/use-record";
import { useSiteGuess } from "@/lib/calls/use-site-guess";
import { APP_NAME, RECORD_MAX, TASTE_SCORE_SHOWN } from "@/lib/config";
import { formatCount, formatFullDate, formatScore } from "@/lib/format";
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

// As tall as the entry is with a guess, its line, the line on what a call is and "Call it" under it, so the
// credits below do not move when it arrives. The number's height follows the screen, as numberClass does.
const roomWithGuess = "min-h-[calc(clamp(38px,6vw,58px)+11.0625rem)]";
// Without the guess the entry is its label, the line on what a call is, and "Call it".
const roomWithoutGuess = "min-h-[6.5rem]";
// The entry is this wide before it arrives and after, whatever it holds. An empty box with no width would sit
// beside the Everyone score on a phone and then drop under it when the words came, pushing the page down.
const widthWithGuess = "w-[17.5rem] max-w-full min-w-0";
const widthWithoutGuess = "w-[17rem] max-w-full min-w-0";
// The line on what a call is. It keeps the height of two lines, which it takes at this width, so the
// button under it stays put when the line changes after a call.
const callLineClass = "block min-h-10 max-w-[30ch] text-sm text-pretty text-soft";

/** The little of the film an entry keeps, so the record can draw its row. The same as a log keeps. */
function toRecordFilm(film: PickedFilm): LogFilm {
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
  /** False leaves the site's guess out, and the entry is the person's call alone. The one switch unless a test says. */
  withGuess?: boolean;
};

/**
 * The Your taste score on a film page: the site's guess of the rating this person will give,
 * with one line on how far off its guesses have been, and a small way to make their own call.
 * It is one entry of the scores list.
 *
 * Once the film has a rating it shows what the site had guessed beside what they gave, and
 * nothing at all when it had no guess: the person's own rating has taken the guess's place.
 *
 * The logs and the record live in the browser, so this arrives a moment after the page. Its
 * room is kept until then. Only a film already rated with nothing on record gives the room back.
 *
 * While the Your taste score is hidden (TASTE_SCORE_SHOWN) the entry is named "Your call" and holds
 * only that: the rating the person expects to give, and once they rate the film, the two side by side.
 * No guess is worked out, shown or frozen, and one kept earlier stays unseen.
 */
export function YourTaste({ film, usual, standIn, withGuess = TASTE_SCORE_SHOWN }: YourTasteProps) {
  const { logs, ready: logsReady } = useMyLogs(standIn);
  const { entries, ready: recordReady, call, takeBack } = useRecord();
  const filmRef = useMemo(() => ({ filmId: film.id, tmdbId: film.tmdbId }), [film.id, film.tmdbId]);
  const ready = logsReady && recordReady;
  const rated = useMemo(() => yourRating(logsOfFilm(logs, filmRef)) !== null, [logs, filmRef]);
  const found = findEntry(entries, filmRef);
  // Without the guess, an entry that is only a kept guess has nothing to show, the same as no entry.
  const entry = withGuess || (found && isCall(found)) ? found : undefined;
  const widthClass = withGuess ? widthWithGuess : widthWithoutGuess;
  const roomClass = `${withGuess ? roomWithGuess : roomWithoutGuess} ${widthClass}`;
  // A rated film gets no guess. A film with a call shows its frozen one, and the guess as it
  // stands now is still kept ready, so taking the call back shows it at once.
  // With no logs to read, nothing is worked out and the server is not asked.
  const { guess, tryAgain } = useSiteGuess(usual, withGuess && ready && !rated ? logs : null);
  // "Call it" was pressed, so the stars are out though no call is made yet.
  const [calling, setCalling] = useState(false);
  const stars = useRef<HTMLDivElement>(null);
  const callIt = useRef<HTMLButtonElement>(null);
  const accuracy = useMemo(() => accuracyLine(accuracyOf(entries)), [entries]);

  if (!ready) return <div aria-hidden="true" className={roomClass} />;
  if (rated && !entry) return null;

  const call_ = entry && isCall(entry) ? entry : null;
  const open = call_ !== null && !isSettled(call_);
  // With the guess shown, a call waits for it, so the guess is frozen beside the call.
  const canCall = !rated && !entry && (!withGuess || (guess !== undefined && guess !== null));

  function takeItBack() {
    takeBack(filmRef);
    setCalling(false);
    // The button is gone once pressed, and "Call it" comes back where the stars were.
    requestAnimationFrame(() => callIt.current?.focus());
  }

  return (
    <div className={rated ? widthClass : roomClass}>
      <dt className="text-sm text-soft">{withGuess ? "Your taste" : "Your call"}</dt>
      <dd className="mt-1.5">
        {withGuess &&
          (entry ? (
            <Kept entry={entry} filmTitle={film.title} />
          ) : (
            guess !== undefined && <Guess guess={guess} accuracy={accuracy} filmTitle={film.title} onTryAgain={tryAgain} />
          ))}

        {entry && isSettled(entry) && <p className={`${lineShape} ${withGuess ? "" : "mt-0"}`}>{keptLine(entry, withGuess)}</p>}

        {/* What a call is, before one is made, and what happens to it, after. Gone once the film is rated. */}
        {(canCall || open) && <p className={`${callLineClass} ${withGuess ? "mt-3" : ""}`}>{open ? CALL_IS_CHECKED : CALL_IS}</p>}

        {canCall && !calling && (
          <p className="mt-2">
            {isRecordFull(entries) ? (
              <span className="text-sm text-soft">Your record is full at {formatCount(RECORD_MAX)} calls.</span>
            ) : (
              <button
                ref={callIt}
                type="button"
                className={quietButton}
                onClick={() => {
                  setCalling(true);
                  // The stars take the button's place, and the keyboard goes with them.
                  requestAnimationFrame(() => stars.current?.querySelector("input")?.focus());
                }}
              >
                Call it
              </button>
            )}
          </p>
        )}

        {/* The stars stay in one place from before a call to after it, so the keyboard keeps its place. */}
        {((canCall && calling) || open) && (
          <div ref={stars} className="mt-2">
            {/* Under the guess the stars say whose they are. Without it the entry's own name already does. */}
            {withGuess && <p className="mb-1.5 text-sm text-soft">Your call</p>}
            <StarRatingInput
              name="call"
              size="small"
              label={`Your call on ${film.title}: the rating you expect to give`}
              value={call_?.mine ?? null}
              onChange={(mine) => call(toRecordFilm(film), mine, withGuess ? frozen(guess) : null)}
            />
          </div>
        )}

        {call_ && open && (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm text-soft">
            <span role="status">Called {dayOf(call_.madeAt)}</span>
            <button type="button" onClick={takeItBack} className={quietButton}>
              Take it back
            </button>
          </p>
        )}
      </dd>
    </div>
  );
}

/** The guess as an entry keeps it, or null when the site has none to state. */
function frozen(guess: SiteGuess | null | undefined): FrozenGuess | null {
  if (guess?.kind !== "guess") return null;
  return { value: guess.value, usual: guess.usual.value, from: guess.usual.from };
}

type GuessProps = {
  guess: SiteGuess | null;
  /** How far off the site's guesses have been, or "" while too few have been answered. */
  accuracy: string;
  filmTitle: string;
  onTryAgain: () => void;
};

/** The site's guess as it stands now, with what it is made from and how far off it has been. Words in its place when there is none. */
function Guess({ guess, accuracy, filmTitle, onTryAgain }: GuessProps) {
  if (guess === null) {
    return (
      <>
        <span role="status" className={wordsClass}>
          The guess didn’t load
        </span>
        <button type="button" onClick={onTryAgain} className={`${quietButton} mt-2`}>
          Try again
        </button>
      </>
    );
  }
  if (guess.kind !== "guess") {
    const leftOut = guess.kind === "few-ratings" ? leftOutLine(guess) : "";
    return (
      <>
        <span className={wordsClass}>{noGuessLine(guess)}</span>
        {leftOut && <span className={lineClass}>{leftOut}</span>}
      </>
    );
  }

  return (
    <CoveredScore filmTitle={filmTitle} what={`${APP_NAME}’s guess`}>
      <span className={numberClass}>
        <span className="sr-only">{APP_NAME} guesses you will give it </span>
        {formatScore(guess.value)}
      </span>
      <span className={lineClass}>{guessLine(guess)}</span>
      {accuracy && <span className={lineClass}>{accuracy}</span>}
    </CoveredScore>
  );
}

/** The guess kept on an entry. It reads the same on every later day, whatever the person rates in between. */
function Kept({ entry, filmTitle }: { entry: Entry; filmTitle: string }) {
  if (!entry.site) {
    // A settled call says so in its own line.
    return isSettled(entry) ? null : <span className={`${lineClass} mt-0`}>{APP_NAME} had no guess.</span>;
  }

  const number = (
    <span className={numberClass}>
      <span className="sr-only">{APP_NAME} guessed you would give it </span>
      {formatScore(entry.site.value)}
    </span>
  );
  // A settled entry is about a film the person has rated, and nothing about a rated film is covered.
  if (isSettled(entry)) return number;

  return (
    <CoveredScore filmTitle={filmTitle} what={`${APP_NAME}’s guess`}>
      {number}
      <span className={lineClass}>{APP_NAME}’s guess, kept from when you called it.</span>
    </CoveredScore>
  );
}

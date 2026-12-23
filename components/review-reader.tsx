"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo, useState } from "react";
import { FollowButton } from "@/components/follow-button";
import { LogFilmButton } from "@/components/log-film";
import { wordsLinkClass } from "@/components/review-layout";
import { Stars } from "@/components/star-rating";
import { WantToWatchButton } from "@/components/want-to-watch-button";
import { formatFullDate } from "@/lib/format";
import type { PickedFilm } from "@/lib/logs/log";
import { logsOfFilm, yourRating, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import type { FilmToSave } from "@/lib/saved/model";

// What the review screen knows about the person reading it. Their logs live in the browser
// (lib/logs/store.ts), so these arrive a moment after the page, each into room kept for it.

type ReaderProps = {
  film: FilmRef;
  /** The stand-in log's entries for this film (see getStandInLogs). */
  standIn: MyLog[];
};

/** The reader's logs of the film, newest first. */
function useLogsOfFilm({ film, standIn }: ReaderProps) {
  const { logs, ready } = useMyLogs(standIn);
  const mine = useMemo(() => logsOfFilm(logs, film), [logs, film]);
  return { mine, ready };
}

type ReaderAndFilmProps = ReaderProps & {
  /** The film as the log window and the "Want to watch" list take it. */
  toLog: PickedFilm;
  toSave: FilmToSave;
};

/**
 * Under the film on someone else's review. A reader who logged it is told when, with a link to
 * what they wrote. Anyone else can log it or save it for later.
 */
export function ReaderAndFilm({ film, standIn, toLog, toSave }: ReaderAndFilmProps) {
  const { mine, ready } = useLogsOfFilm({ film, standIn });
  const newest = mine[0];
  const wrote = mine.find((log) => log.text.trim() !== "");

  return (
    // As tall as its tallest state, so the review below never moves when the logs are read.
    <div className="mt-3 min-h-[98px] min-[861px]:mt-4 min-[861px]:min-h-[68px]">
      {!ready ? null : newest ? (
        <>
          <p className="text-[15px] text-soft tabular-nums">
            {newest.watchedOn ? (
              <>
                You logged it on <time dateTime={newest.watchedOn}>{formatFullDate(newest.watchedOn)}</time>.
              </>
            ) : (
              "You logged it."
            )}
          </p>
          {wrote && (
            <Link href={`/reviews/${wrote.id}` as Route} className={wordsLinkClass}>
              Your review
            </Link>
          )}
        </>
      ) : (
        // On a phone each button is as wide as the column beside the poster.
        <div className="flex flex-wrap gap-2.5 max-[860px]:[&>button]:w-full">
          <LogFilmButton film={toLog} variant="white">
            Log this film
          </LogFilmButton>
          <WantToWatchButton film={toSave} />
        </div>
      )}
    </div>
  );
}

/** The reader's own rating beside the writer's: "You gave it" and small stars. Nothing when they have not rated the film. */
export function YouGaveIt(props: ReaderProps) {
  const { mine, ready } = useLogsOfFilm(props);
  const rating = ready ? yourRating(mine) : null;
  if (rating === null) return null;

  return (
    <span className="flex items-center gap-2 text-[15px] text-soft">
      You gave it <Stars rating={rating} />
    </span>
  );
}

/**
 * Follow beside the writer. Like the People page, the choice is kept only in the page for now
 * and is gone on reload: the Follow API (#31) replaces the `following` kept here.
 */
export function FollowWriter({ name, following: startsFollowing }: { name: string; following: boolean }) {
  const [following, setFollowing] = useState(startsFollowing);
  return <FollowButton name={name} following={following} onChange={setFollowing} />;
}

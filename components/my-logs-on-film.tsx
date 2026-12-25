"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo } from "react";
import { LogActions } from "@/components/log-actions";
import { Stars } from "@/components/star-rating";
import { FILM_OWN_LOGS_SHOWN } from "@/lib/config";
import { formatCount, formatFullDate } from "@/lib/format";
import { logStatus } from "@/lib/logs/log";
import { logsOfFilm, rewatchIds, yourRating, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * The person's own rating and logs of this film, on its page. Nothing is drawn for a film
 * they have not logged. The logs live in the browser (lib/logs/store.ts), so this arrives
 * a moment after the page.
 *
 * `standIn` is the stand-in log's entries for this film (see getStandInLogs).
 */
export function MyLogsOnFilm({ film, standIn }: { film: FilmRef; standIn: MyLog[] }) {
  const { logs, ready, own } = useMyLogs(standIn);
  const mine = useMemo(() => logsOfFilm(logs, film), [logs, film]);
  const rewatches = useMemo(() => rewatchIds(mine), [mine]);

  if (!ready || mine.length === 0) return null;

  const rating = yourRating(mine);
  const shown = mine.slice(0, FILM_OWN_LOGS_SHOWN);
  const more = mine.length - shown.length;

  return (
    <section aria-labelledby="my-logs-on-film" className="mt-5 max-w-[46ch]">
      <h2 id="my-logs-on-film" className="flex flex-wrap items-center gap-x-3 text-sm text-soft">
        <span>{rating === null ? "You logged this" : "Your rating"}</span>
        {rating !== null && (
          <span className="text-xl">
            <Stars rating={rating} />
          </span>
        )}
      </h2>
      <ul className="mt-1.5 text-sm text-soft">
        {shown.map((log) => (
          // On a phone each row is tall enough to tap the link to its review, which is as tall as the row.
          <li key={log.id} className="flex flex-wrap items-baseline gap-x-2 border-t border-line py-1.5 tabular-nums max-sm:min-h-11 max-sm:items-center">
            {log.watchedOn ? <time dateTime={log.watchedOn}>{formatFullDate(log.watchedOn)}</time> : <span>No watch date</span>}
            {rewatches.has(log.id) && <span>Rewatch</span>}
            {/* With one log its rating is the one above. With several, each says its own. */}
            {mine.length > 1 && log.rating !== undefined && (
              <span>
                <Stars rating={log.rating} />
              </span>
            )}
            {log.rating === undefined && log.didNotFinish && <span>Did not finish</span>}
            {log.text.trim() !== "" && (
              <Link href={`/reviews/${log.id}` as Route} className={`${quietLink} max-sm:-my-3 max-sm:py-3`}>
                {logStatus(log)}
              </Link>
            )}
            {/* Only the person's own log can be changed. The stand-in log is not theirs. */}
            {own && (
              <span className="-my-1.5 ml-auto flex self-center text-base text-ink">
                <LogActions log={log} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="border-t border-line pt-1.5 text-sm text-soft tabular-nums">
          and {formatCount(more)} more in{" "}
          <Link href="/profile/log" className={quietLink}>
            your log
          </Link>
        </p>
      )}
    </section>
  );
}

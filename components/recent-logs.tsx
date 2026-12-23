"use client";

import type { Route } from "next";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { PROFILE_RECENT_LOGS } from "@/lib/config";
import { formatDay } from "@/lib/format";
import { newestLogs } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm } from "@/lib/logs/view";

/**
 * The newest few logs, near the top of the profile: what the person has been watching, at a
 * glance, before the long lists. Each is a small poster, the title, the rating and the day.
 * It reads the same logs as "Your log" further down, which has every one of them.
 * With nothing logged it draws nothing, because "Your log" already says so.
 */
export function RecentLogs({ around }: { around: LogSurroundings }) {
  const { logs, ready, catalogue } = useLogsAround(around);
  const newest = useMemo(() => newestLogs(logs, PROFILE_RECENT_LOGS), [logs]);

  if (!ready || newest.length === 0) return null;

  return (
    <section aria-labelledby="recent-logs" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 id="recent-logs" className="text-xl leading-tight font-semibold">
          Recently watched
        </h2>
        {logs.length > newest.length && (
          <a
            href="#your-log"
            className="tap-room rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
          >
            Your whole log
          </a>
        )}
      </div>
      {/* A short list on a phone, and a single row on a wide screen. */}
      <ul className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        {newest.map((log) => {
          const film = shownFilm(log.film, catalogue);
          return (
            <li
              key={log.id}
              className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3"
              // Stars take the film's own color, when we know it.
              style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
            >
              <Poster title={film.title} src={film.poster} color={film.accent} sizes="44px" decorative />
              <div className="min-w-0">
                <h3 className="truncate leading-snug font-semibold">
                  {film.href ? (
                    <Link href={film.href as Route} className="hover:underline">
                      {film.title}
                    </Link>
                  ) : (
                    film.title
                  )}
                </h3>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-soft">
                  {log.rating !== undefined ? <Stars rating={log.rating} /> : <span>{log.didNotFinish ? "Did not finish" : "Not rated"}</span>}
                  {log.watchedOn && (
                    <time dateTime={log.watchedOn} className="whitespace-nowrap tabular-nums">
                      {formatDay(log.watchedOn)}
                    </time>
                  )}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

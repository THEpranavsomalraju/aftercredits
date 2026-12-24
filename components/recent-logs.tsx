"use client";

import type { Route } from "next";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { FilmCard } from "@/components/film-card";
import { quietAction, SectionHead, sectionClass } from "@/components/profile-parts";
import { Stars } from "@/components/star-rating";
import { PROFILE_RECENT_LOGS } from "@/lib/config";
import { formatDay } from "@/lib/format";
import { newestLogs } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm } from "@/lib/logs/view";

/**
 * The newest few logs, first on the profile: what the person has been watching, as one row of posters, each
 * with its title and year, the rating and the day. On a phone the row moves sideways.
 * It reads the same logs as the whole log, which it links to.
 * With nothing logged it draws nothing, because "Your log" already says so.
 */
export function RecentLogs({ around }: { around: LogSurroundings }) {
  const { logs, ready, catalogue } = useLogsAround(around);
  const newest = useMemo(() => newestLogs(logs, PROFILE_RECENT_LOGS), [logs]);

  if (!ready || newest.length === 0) return null;

  return (
    // film-layer and film-strip are the Films page's row of posters, so the posters are the same size here.
    <section aria-labelledby="recent-logs" className={`film-layer ${sectionClass}`}>
      <SectionHead id="recent-logs" title="Recently watched">
        <Link href="/profile/log" className={quietAction}>
          Whole log
        </Link>
      </SectionHead>
      <ul className="film-strip film-strip-small film-strip-one-line">
        {newest.map((log) => {
          const film = shownFilm(log.film, catalogue);
          return (
            <FilmCard key={log.id} film={{ id: log.id, title: film.title, year: film.year, poster: film.poster, accent: film.accent, href: film.href as Route | undefined }} sizes="(min-width: 640px) 180px, 32vw">
              <p
                className="mt-0.5 flex items-center justify-between gap-2 text-sm text-soft"
                // Stars take the film's own color, when we know it.
                style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
              >
                {log.rating !== undefined ? <Stars rating={log.rating} /> : <span className="truncate">{log.didNotFinish ? "Did not finish" : "Not rated"}</span>}
                {log.watchedOn && (
                  <time dateTime={log.watchedOn} className="whitespace-nowrap tabular-nums">
                    {formatDay(log.watchedOn)}
                  </time>
                )}
              </p>
            </FilmCard>
          );
        })}
      </ul>
    </section>
  );
}

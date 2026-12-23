"use client";

import { useMemo, type ReactNode } from "react";
import { HistoryPictureButtons } from "@/components/history-picture";
import { TasteRead, TmdbNotice, revealStep } from "@/components/taste-read";
import { REVIEW_MIN_CHARS } from "@/lib/config";
import { formatCount, formatScore } from "@/lib/format";
import type { ImportStats } from "@/lib/import/stats";
import { readFilms } from "@/lib/import/taste";
import { useReadLookup } from "@/lib/import/use-read-lookup";
import type { ParsedExport } from "@/lib/letterboxd/parse";

type ImportStatsViewProps = {
  /** The films and viewings the figures were made from. The taste read is made from the same ones. */
  whole: Pick<ParsedExport, "films" | "diary">;
  stats: ImportStats;
  /** How many films the export has saved for later. */
  wanted?: number;
  /** How many lists the export has. */
  lists?: number;
  /** True for our own download: every review comes back as it was, so there is nothing to choose. */
  asTheyWere?: boolean;
  /** What the screen puts straight after the read and before the counts: on the public screen, the way to keep the films. */
  children?: ReactNode;
  /** What the screen puts under the counts. It arrives with them, as the last step. */
  footer?: ReactNode;
};

/**
 * What a file says about a person's watching. First the short read of their taste, led by
 * their own posters (components/taste-read.tsx), then whatever the screen puts after it, then the
 * plain counts and the films by decade.
 *
 * Nothing shows until the few films the read needs have been looked up, or the wait is over,
 * so that all of it arrives in one moment. With nothing found, everything that needs no lookup still shows.
 */
export function ImportStatsView({ whole, stats, wanted = 0, lists = 0, asTheyWere = false, children, footer }: ImportStatsViewProps) {
  const films = useMemo(() => readFilms(whole), [whole]);
  const found = useReadLookup(films);
  const busiest = Math.max(...stats.decades.map((decade) => decade.count), 1);

  if (!found) {
    return (
      <p role="status" className="mt-8 text-soft">
        Finding your posters
      </p>
    );
  }

  return (
    <>
      <TasteRead films={films} found={found} />

      {children && (
        <div className="read-in" style={revealStep("signIn")}>
          {children}
        </div>
      )}

      <div className="read-in" style={revealStep("rest")}>
        <section aria-labelledby="import-history" className="mt-12">
          <h2 id="import-history" className="text-xl leading-tight font-semibold">
            Your history
          </h2>

          <dl className="mt-4 flex flex-wrap gap-x-9 gap-y-4">
            <Figure label="Films" value={formatCount(stats.films)} />
            <Figure label="Ratings" value={formatCount(stats.ratings)} />
            <Figure label="Reviews" value={formatCount(stats.reviews)} />
            <Figure label="Average rating" value={stats.averageRating === null ? "None yet" : formatScore(stats.averageRating)} />
            {wanted > 0 && <Figure label="For Want to watch" value={formatCount(wanted)} />}
            {lists > 0 && <Figure label={lists === 1 ? "List" : "Lists"} value={formatCount(lists)} />}
          </dl>

          <div className="mt-4 grid max-w-[60ch] gap-1 text-soft">
            {stats.watchedYears && <p>{watchedLine(stats.watchedYears)}</p>}
            {stats.reviews > 0 && <p>{reviewLine(stats, asTheyWere)}</p>}
          </div>

          {stats.decades.length > 0 && (
            <>
              <h3 className="mt-7 border-b border-line pb-2 text-sm text-soft">Films by release decade</h3>
              {/* Plain gray bars. The accent color is kept for stars, the taste score and the main button. */}
              <ul className="mt-3 grid max-w-[560px] gap-1.5">
                {stats.decades.map(({ decade, count }) => (
                  <li key={decade} className="grid grid-cols-[3.5rem_minmax(0,1fr)_3rem] items-center gap-3 text-sm tabular-nums">
                    <span className="text-soft">{decade}s</span>
                    <span aria-hidden="true" className="h-2.5 rounded-xs bg-raised">
                      {count > 0 && (
                        <span className="block h-full min-w-0.5 rounded-xs bg-soft" style={{ width: `${(count / busiest) * 100}%` }} />
                      )}
                    </span>
                    <span className="text-right">
                      {formatCount(count)}
                      <span className="sr-only">{count === 1 ? " film" : " films"}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {stats.filmsWithoutYear > 0 && (
                <p className="mt-2 text-sm text-soft">
                  {stats.filmsWithoutYear === 1
                    ? "1 film has no year in your file, so it is not in the chart."
                    : `${formatCount(stats.filmsWithoutYear)} films have no year in your file, so they are not in the chart.`}
                </p>
              )}
            </>
          )}

          <HistoryPictureButtons stats={stats} wanted={wanted} lists={lists} />
        </section>

        {footer}

        {found.size > 0 && <TmdbNotice />}
      </div>
    </>
  );
}

/** One number with its name under it. Smaller than the read above, which is what the page is for. */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-soft">{label}</dt>
      <dd className="text-xl leading-tight font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function watchedLine(years: { first: number; last: number }): string {
  return years.first === years.last ? `Watched in ${years.first}.` : `Watched from ${years.first} to ${years.last}.`;
}

function reviewLine(stats: ImportStats, asTheyWere: boolean): string {
  const longEnough =
    stats.reviews === 1
      ? stats.publishableReviews === 1
        ? "Your review is long enough to publish here"
        : "Your review is too short to publish here"
      : `${formatCount(stats.publishableReviews)} of your ${formatCount(stats.reviews)} reviews ${stats.publishableReviews === 1 ? "is" : "are"} long enough to publish here`;
  const takes = `${longEnough}, which takes ${REVIEW_MIN_CHARS} characters.`;
  return asTheyWere ? takes : `${takes} You choose whether they are published or kept private.`;
}

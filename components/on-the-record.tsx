"use client";

import type { Route } from "next";
import Link from "next/link";
import { Poster } from "@/components/poster";
import { closerOf, recordOf, scoreLine, type Call, type Closer, type SettledCall } from "@/lib/calls/model";
import { useCalls } from "@/lib/calls/use-calls";
import { APP_NAME, RECORD_SETTLED_SHOWN } from "@/lib/config";
import { formatCount, formatDayAndYear, formatRating, formatScore } from "@/lib/format";
import { filmKeyOf } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm, type Catalogue } from "@/lib/logs/view";
import { localDay } from "@/lib/saved/model";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/**
 * "On the record", on the person's own profile: every call they made on a film before
 * watching it, beside the site's guess, and who was closer once they logged it. The score,
 * the average miss of each, the settled calls as posters, and the calls still open.
 *
 * Only the person sees it. The calls live in their browser (lib/calls/store.ts).
 */
export function OnTheRecord({ around }: { around: LogSurroundings }) {
  const { calls, ready } = useCalls();
  const { catalogue } = useLogsAround(around);
  const record = recordOf(calls);
  const scored = record.site + record.you + record.ties;
  const shown = record.settled.slice(0, RECORD_SETTLED_SHOWN);
  const earlier = record.settled.length - shown.length;

  return (
    <section aria-labelledby="on-the-record" className="mt-10">
      <h2 id="on-the-record" className="text-xl leading-tight font-semibold">
        On the record
      </h2>

      {/* The calls live in the browser, so the server and the first moment in the browser draw only the heading. */}
      {ready && calls.length === 0 && (
        <p className="mt-2 max-w-[52ch] text-soft">
          Call your rating on a film’s page before you watch it, and once you log it this shows whether you or{" "}
          {APP_NAME}’s guess was closer.{" "}
          <Link href="/films" className={quietLink}>
            Browse films
          </Link>
        </p>
      )}

      {ready && calls.length > 0 && (
        <>
          {scored > 0 ? (
            <>
              <p className="mt-2 text-[clamp(22px,3.4vw,30px)] leading-tight font-semibold tracking-[-0.01em] tabular-nums">
                {scoreLine(record)}
              </p>
              {record.siteMiss !== null && record.yourMiss !== null && (
                <p className="mt-1 text-sm text-soft tabular-nums">
                  Average miss: {APP_NAME} {formatScore(record.siteMiss)} stars, you {formatScore(record.yourMiss)}{" "}
                  stars
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 max-w-[52ch] text-soft">
              Nothing is scored yet. A call is settled when you log its film with a rating.
            </p>
          )}

          {shown.length > 0 && (
            <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3 gap-y-5">
              {shown.map((call) => (
                <SettledCard key={filmKeyOf(call.film)} call={call} catalogue={catalogue} />
              ))}
            </ul>
          )}
          {earlier > 0 && (
            <p className="mt-3 text-sm text-soft tabular-nums">
              and {formatCount(earlier)} earlier {earlier === 1 ? "call" : "calls"}
            </p>
          )}

          {record.open.length > 0 && (
            <section aria-labelledby="open-calls" className={`max-w-[760px] ${shown.length > 0 ? "mt-8" : "mt-4"}`}>
              <h3 id="open-calls" className="border-b border-line pb-2 text-sm text-soft">
                Open calls
              </h3>
              <ul>
                {record.open.map((call) => (
                  <OpenRow key={filmKeyOf(call.film)} call={call} catalogue={catalogue} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}

/** One settled call: the poster, and under it what the person gave, what the site said and what they said. */
function SettledCard({ call, catalogue }: { call: SettledCall; catalogue: Catalogue }) {
  const film = shownFilm(call.film, catalogue);
  const closer = closerOf(call);

  return (
    <li>
      <Poster
        title={film.title}
        year={film.year}
        src={film.poster}
        color={film.accent}
        href={film.href as Route | undefined}
        sizes="(min-width: 640px) 120px, 30vw"
      />
      <dl className="mt-1.5 text-sm leading-snug tabular-nums">
        <Figure label="You gave" value={call.settled.gave} strong />
        {call.site ? (
          <Figure label={APP_NAME} value={call.site.value} strong={closer !== "you"} />
        ) : (
          <div className="text-soft">Not scored</div>
        )}
        <Figure label="You said" value={call.mine} strong={closer !== "site"} />
      </dl>
      {closer && <p className="sr-only">{closerWords(closer)}</p>}
    </li>
  );
}

function closerWords(closer: Closer): string {
  return closer === "tie" ? "A tie." : closer === "site" ? `${APP_NAME} was closer.` : "You were closer.";
}

/** One of the three numbers under a poster. The closer guess is set in the main text color, and the other in gray. */
function Figure({ label, value, strong }: { label: string; value: number; strong: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "" : "text-soft"}`}>
      <dt>{label}</dt>
      <dd>{formatRating(value)}</dd>
    </div>
  );
}

/** One open call: the film, the two numbers, and the day the call was made. */
function OpenRow({ call, catalogue }: { call: Call; catalogue: Catalogue }) {
  const film = shownFilm(call.film, catalogue);
  const day = localDay(new Date(call.madeAt));
  const title = film.year === undefined ? film.title : `${film.title} (${film.year})`;

  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-line py-2.5">
      {film.href ? (
        <Link href={film.href as Route} className="tap-room rounded-xs hover:underline">
          {title}
        </Link>
      ) : (
        <span>{title}</span>
      )}
      <span className="text-sm text-soft tabular-nums">
        You said {formatRating(call.mine)}, {call.site ? `${APP_NAME} ${formatRating(call.site.value)}` : `${APP_NAME} had no guess`},{" "}
        called <time dateTime={day}>{formatDayAndYear(day)}</time>
      </span>
    </li>
  );
}

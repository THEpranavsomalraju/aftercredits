"use client";

import Link from "next/link";
import type { Route } from "next";
import { WhatReadersSaid } from "@/components/appreciations";
import { Button, buttonClass } from "@/components/button";
import { PageTint } from "@/components/page-tint";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import type { SaidTotals } from "@/lib/appreciations/model";
import { formatFullDate } from "@/lib/format";
import { watchDetailsLine } from "@/lib/logs/log";
import { setPublished, type MyLog } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm } from "@/lib/logs/view";

const columnClass = "mx-auto w-full max-w-[720px] px-4";

/**
 * What the person wrote on one of their own logs, on the review screen. It is drawn in the
 * browser because that is where their logs are read (lib/logs/store.ts). Under the words it says
 * what readers said about them and who can read them, and lets the person publish the review or make it private again.
 *
 * The words are always drawn as text. A review brought from another place can hold markup,
 * and it is shown as the characters it is, never run.
 */
export function MyReview({ id, around, said }: { id: string; around: LogSurroundings; said?: SaidTotals }) {
  const { logs, own, ready, failed, retry, keptIn, catalogue, change } = useLogsAround(around);

  if (failed) {
    return (
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">This review didn’t load</h1>
        <Button onClick={retry} className="mt-2">
          Try again
        </Button>
      </main>
    );
  }

  if (!ready) {
    return (
      <main aria-busy="true" aria-label="Loading the review" className={`${columnClass} pt-[clamp(32px,8vw,104px)] pb-20`}>
        <div className="aspect-[2/3] w-[clamp(72px,14vw,104px)] rounded-poster bg-raised" />
        <div className="mt-9 h-10 w-52 max-w-[70%] rounded-button bg-raised" />
        <div className="mt-6 h-60 rounded-button bg-raised" />
      </main>
    );
  }

  const log = logs.find((one) => one.id === id);
  if (!log || log.text.trim() === "") return <ReviewMissing inAccount={keptIn === "account"} />;

  const film = shownFilm(log.film, catalogue);
  const credit = [film.year, film.director ? `directed by ${film.director}` : ""].filter(Boolean).join(", ");
  const details = watchDetailsLine(log);

  return (
    <main className="pb-20">
      {film.accent && <PageTint color={film.accent} />}

      <article className={`${columnClass} pt-[clamp(32px,8vw,104px)]`}>
        {/* The film this review is about. */}
        <div className="grid grid-cols-[clamp(72px,14vw,104px)_minmax(0,1fr)] items-end gap-x-5">
          <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="104px" href={film.href as Route | undefined} />
          <p className="pb-1">
            {film.href ? (
              <Link href={film.href as Route} className="text-lg leading-snug font-semibold hover:underline">
                {film.title}
              </Link>
            ) : (
              <span className="text-lg leading-snug font-semibold">{film.title}</span>
            )}
            {credit && <span className="block text-sm text-soft">{credit}</span>}
          </p>
        </div>

        <h1 className="mt-9 text-[clamp(26px,4.4vw,38px)] leading-tight font-bold tracking-tight">
          Your review
        </h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {log.rating !== undefined && (
            <span className="text-2xl">
              <Stars rating={log.rating} />
            </span>
          )}
          {log.watchedOn && (
            <time dateTime={log.watchedOn} className="text-sm text-soft tabular-nums">
              Watched {formatFullDate(log.watchedOn)}
            </time>
          )}
        </p>
        {details && <p className="mt-1 text-sm wrap-anywhere text-soft">{details}</p>}
        {log.tags && log.tags.length > 0 && <p className="mt-1 text-sm wrap-anywhere text-soft">Tags: {log.tags.join(", ")}</p>}

        {/* Line breaks the writer typed are kept. The words are text and nothing else. */}
        <p className="mt-6 max-w-[65ch] font-read text-[clamp(18px,2.2vw,21px)] leading-[1.65] text-pretty whitespace-pre-line [overflow-wrap:anywhere]">
          {log.text}
        </p>

        {/* What readers said. Only the writer is on this screen. */}
        <WhatReadersSaid totals={said} className="mt-6" />

        <WhoCanRead log={log} onChange={own ? (publish) => change((all) => setPublished(all, log.id, publish)) : undefined} />

        {film.href && (
          <p className="mt-9 border-t border-line pt-6">
            <Link href={film.href as Route} className={buttonClass("white")}>
              Go to {film.title}
            </Link>
          </p>
        )}
      </article>
    </main>
  );
}

/**
 * Who can read these words, and the one press that changes it. Without `onChange` (the
 * stand-in log, which is nobody's own) it only says.
 */
function WhoCanRead({ log, onChange }: { log: MyLog; onChange?: (publish: boolean) => void }) {
  // The same words a row in the log uses for this log (logStatus in lib/logs/log.ts).
  const line = log.onlyMe ? "Private" : log.unpublished ? "Private review" : "Published";

  return (
    <div className="mt-6 max-w-[65ch] text-sm text-soft">
      <p role="status" className="tabular-nums">
        {line}
      </p>
      {onChange && !log.onlyMe && (
        <Button variant="quiet" className="mt-3" onClick={() => onChange(Boolean(log.unpublished))}>
          {log.unpublished ? "Publish this review" : "Make this review private"}
        </Button>
      )}
    </div>
  );
}

/**
 * The same words as the page for a review we do not have (app/(app)/reviews/[id]/not-found.tsx). Where this
 * browser keeps the log, it adds that a person's own reviews are only in the browser they wrote them in.
 */
function ReviewMissing({ inAccount }: { inAccount: boolean }) {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">That review isn&rsquo;t here</h1>
      <p className="max-w-[46ch] text-soft">
        The link may be old, or the review was removed.{!inAccount && " Your own reviews only open in the browser you wrote them in."}
      </p>
      <Link href="/" className={`${buttonClass("white")} mt-2`}>
        Go home
      </Link>
    </main>
  );
}

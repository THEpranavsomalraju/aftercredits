"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonClass } from "@/components/button";
import { LogActions } from "@/components/log-actions";
import { MyReviewCheck } from "@/components/my-review-check";
import { PageTint } from "@/components/page-tint";
import { MoreReviews, ReviewLayout, ReviewLoading, reviewPartClass, reviewWordsClass, wordsLinkClass } from "@/components/review-layout";
import { ThanksReceived } from "@/components/review-responses";
import { Stars } from "@/components/star-rating";
import { MORE_FROM_WRITER_COUNT } from "@/lib/config";
import { formatFullDate } from "@/lib/format";
import { watchDetailsLine } from "@/lib/logs/log";
import { newestFirst, setPublished, type MyLog } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm } from "@/lib/logs/view";
import { showsThanksReceived } from "@/lib/responses/model";
import { canPublish, openingLine } from "@/lib/reviews";
import { reviewsAddress } from "@/lib/reviews/wire";

/**
 * What the person wrote on one of their own logs, on the review screen. It is drawn in the
 * browser because that is where their logs are read (lib/logs/store.ts). Under the words it says
 * who thanked them and who can read the words, and lets the person publish the review or make it
 * private again. There is nothing to say back to your own review.
 *
 * The words are always drawn as text. A review brought from another place can hold markup,
 * and it is shown as the characters it is, never run.
 */
export function MyReview({ id, around, thanks }: { id: string; around: LogSurroundings; thanks?: string[] }) {
  const { logs, own, ready, failed, retry, keptIn, catalogue, change } = useLogsAround(around);
  // True once the review was published or made private on this screen.
  const [changedHere, setChangedHere] = useState(false);
  // The tab of the film's page this review sits in (#44), once the review check has said. Reviews until then.
  const [inThoughts, setInThoughts] = useState<string | null>(null);
  // True from the moment the person deletes this log here, so the moment before their log opens does not say the review is missing.
  const [deleting, setDeleting] = useState(false);
  // True once the person took the words off this log here. There is then no review to show, and their log opens.
  const [emptied, setEmptied] = useState(false);
  const router = useRouter();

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

  if (!ready) return <ReviewLoading />;

  const log = logs.find((one) => one.id === id);
  if (!log && deleting) {
    return (
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center px-4 text-center">
        <h1 role="status" className="text-4xl leading-tight font-bold tracking-tight text-balance">
          Log deleted
        </h1>
      </main>
    );
  }
  if (log && emptied && log.text.trim() === "") return <ReviewLoading />;
  if (!log || log.text.trim() === "") return <ReviewMissing inAccount={keptIn === "account"} />;

  const film = shownFilm(log.film, catalogue);
  const details = watchDetailsLine(log);
  // A few of the other things they wrote, newest first.
  const more = logs
    .filter((one) => one.id !== log.id && one.text.trim() !== "")
    .sort(newestFirst)
    .slice(0, MORE_FROM_WRITER_COUNT);

  return (
    <>
      {film.accent && <PageTint color={film.accent} />}

      <ReviewLayout film={film}>
        <h1 className="text-[clamp(26px,3vw,34px)] leading-[1.1] font-bold tracking-[-0.02em]">Your review</h1>
        {/* Not a paragraph: the menu at its end holds windows of its own. */}
        {/* The menu keeps its place at the end of the first line when the rating and the day wrap on a phone. */}
        <div className="mt-[22px] flex items-start gap-x-3">
          <div className="flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-x-[18px] gap-y-1.5">
            {log.rating !== undefined && (
              <span className="flex text-2xl">
                <Stars rating={log.rating} />
              </span>
            )}
            {log.watchedOn && (
              <time dateTime={log.watchedOn} className="text-sm text-soft tabular-nums">
                Watched {formatFullDate(log.watchedOn)}
              </time>
            )}
          </div>
          {/* The things done rarely, at the end of the line. Only the person's own log can be changed. */}
          {own && (
            <span className="flex shrink-0">
              <LogActions
                log={log}
                onEdited={(saved) => {
                  // The check starts from the new words, a moment after the save (see MyReviewCheck).
                  setChangedHere(true);
                  if (saved.text.trim() !== "") return;
                  setEmptied(true);
                  router.replace("/profile/log");
                }}
                onDeleteSent={() => setDeleting(true)}
                // Replaced, so going back does not land on a review that is no longer there.
                onDeleted={() => router.replace("/profile/log")}
              />
            </span>
          )}
        </div>
        {details && <p className="mt-1.5 text-sm wrap-anywhere text-soft">{details}</p>}
        {log.tags && log.tags.length > 0 && <p className="mt-1 text-sm wrap-anywhere text-soft">Tags: {log.tags.join(", ")}</p>}

        {/* Line breaks the writer typed are kept. The words are text and nothing else. */}
        <p className={reviewWordsClass}>{log.text}</p>

        {/* Who thanked them. Only the writer is on this screen. */}
        <ThanksReceived names={showsThanksReceived(own) ? thanks : undefined} place="page" className="mt-[30px]" />

        <WhoCanRead
          log={log}
          onChange={
            own
              ? (publish) => {
                  setChangedHere(true);
                  change((all) => setPublished(all, log.id, publish));
                }
              : undefined
          }
        />

        {/* What the review check found, for a review of their own that anyone may read and the account keeps (#44). */}
        {own && keptIn === "account" && !log.onlyMe && !log.unpublished && canPublish(log.text) && (
          <MyReviewCheck
            key={`${log.id} ${log.text}`}
            logId={log.id}
            settled={!changedHere}
            onSits={(tab) => setInThoughts(tab === "thoughts" ? `${log.id} ${log.text}` : null)}
          />
        )}

        {film.href && (
          <p className={reviewPartClass}>
            {/* Either way the film's page opens on that tab, and not at its top. */}
            {inThoughts === `${log.id} ${log.text}` && !log.onlyMe && !log.unpublished ? (
              <Link href={reviewsAddress(film.href, "thoughts") as Route} className={wordsLinkClass}>
                All thoughts on {film.title}
              </Link>
            ) : (
              <Link href={reviewsAddress(film.href) as Route} className={wordsLinkClass}>
                All reviews of {film.title}
              </Link>
            )}
          </p>
        )}

        <MoreReviews
          heading="More of yours"
          reviews={more.map((one) => ({
            id: one.id,
            film: shownFilm(one.film, catalogue),
            rating: one.rating,
            opening: openingLine({ text: one.text }),
          }))}
        />
      </ReviewLayout>
    </>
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
    <div className="mt-[18px] text-sm text-soft">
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

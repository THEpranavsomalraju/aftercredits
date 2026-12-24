"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/button";
import { FilmReview, OwnFilmReview } from "@/components/film-review";
import { orderForReader } from "@/lib/films/detail";
import type { Person, ShownReview } from "@/lib/films/types";
import { filmIdForTmdb, logsOfFilm, rewatchIds, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import { sendBlock } from "@/lib/people/account";
import type { Reader } from "@/lib/people/reader";
import { showsThanksReceived } from "@/lib/responses/model";
import { useWritersNotForMe } from "@/lib/responses/use-responses";
import { canPublish } from "@/lib/reviews";
import { toShownReview } from "@/lib/reviews/shown";
import { reviewsAnswerSchema, type ReviewTab } from "@/lib/reviews/wire";

type FilmReviewsProps = {
  film: FilmRef;
  /**
   * The film's reviews. From the database they are the first page, already in the order made for the reader
   * (lib/reviews/saved.ts). The demo's made-up ones are newest first, and `reader` orders them here.
   */
  reviews: ShownReview[];
  /** What to ask for the page after those with. Only reviews from the database have more pages. */
  more?: string | null;
  /** The first page of the same reviews newest first, from the database, when that is another order. "Newest" shows it. */
  newest?: { reviews: ShownReview[]; next: string | null };
  /** The people who wrote them. Their colors fill the avatars. */
  people: Person[];
  /** Who the reader follows and whose taste is close to theirs. Null when that is not known. */
  reader: Reader | null;
  /** The signed-in person's id, where reviews come from the database. Each review then has its menu (see FilmReview). */
  account?: string;
  /** The stand-in log's entries for this film (see getStandInLogs). */
  standIn: MyLog[];
  /** Who thanked the reader for their own reviews, by log id. */
  thanks: Record<string, string[]>;
  /** Which tab this list is (#44). Reviews when it is not said. */
  tab?: ReviewTab;
  /** The reader's own reviews of the film that sit in Thoughts, by log id. Every other one of theirs sits in Reviews. */
  mineInThoughts?: string[];
};

// A choice set as words, the way the site sets its quiet controls.
const undoClass =
  "inline-flex min-h-11 cursor-pointer items-center rounded-xs text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

/** Can other people read what this log says? Only a review that is neither private nor kept back. */
const isPublished = (log: MyLog) => !log.onlyMe && !log.unpublished && canPublish(log.text);

/**
 * One tab of what is written about a film. The reader's own review is on top of the tab it sits in. In Reviews
 * the rest come in the order made for them: writers they follow first, then everyone else, with the writers they
 * pressed “Not for me” on last. "Newest" switches to plain newest first. Thoughts are newest first and have no
 * other order.
 *
 * Reviews from the database come in that order already, across every page, and each order has pages of its own.
 */
export function FilmReviews({ film, reviews: firstPage, more, newest, people, reader, account, standIn, thanks, tab = "reviews", mineInThoughts }: FilmReviewsProps) {
  const [newestFirst, setNewestFirst] = useState(false);
  // The writers the reader blocked from this list since the page was drawn. Their reviews are gone from it at
  // once, and one line stands where the first was, with a way to take the block back.
  const [blockedHere, setBlockedHere] = useState<string[]>([]);
  // Why the last "Undo" was not saved, and whose it was.
  const [notUndone, setNotUndone] = useState<{ author: string; reason: string } | null>(null);

  function undoBlock(author: string) {
    if (account === undefined) return;
    setNotUndone(null);
    void sendBlock(account, author, false).then((sent) => {
      if (sent.ok) setBlockedHere((all) => all.filter((one) => one !== author));
      else setNotUndone({ author, reason: sent.reason });
    });
  }
  const forReaderPages = useLaterPages(film.tmdbId, tab, firstPage, more ?? null);
  const newestPages = useLaterPages(film.tmdbId, tab, newest?.reviews ?? [], newest?.next ?? null, "newest");

  const { logs, own: ownLogs } = useMyLogs(standIn);
  const mine = useMemo(() => logsOfFilm(logs, film), [logs, film]);
  // Their published review is drawn in the tab it sits in, and in Reviews while the check has not answered.
  const own = mine.filter(isPublished).find((log) => (mineInThoughts?.includes(log.id) ? "thoughts" : "reviews") === tab);

  // The reader's own review is drawn on top, from their own log. From the database it would come a second time.
  const reviews = useMemo(() => forReaderPages.reviews.filter((review) => review.id !== own?.id), [forReaderPages.reviews, own]);
  const inNewestOrder = useMemo(
    () => (newest ? newestPages.reviews.filter((review) => review.id !== own?.id) : reviews),
    [newest, newestPages.reviews, reviews, own],
  );

  const notForMe = useWritersNotForMe();
  const forReader = useMemo(() => orderForReader(reviews, reader, notForMe), [reviews, reader, notForMe]);
  // With nobody followed, no match and nobody marked, both orders are the same, and the switch would do nothing.
  const hasOrders = tab === "reviews" && (newest !== undefined || forReader.some((review, at) => review !== reviews[at]));
  const showsNewest = hasOrders && newestFirst;
  const ordered = showsNewest ? inNewestOrder : forReader;
  const { next, loading, failed, showMore } = showsNewest && newest ? newestPages : forReaderPages;

  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  // Thoughts has a tab only when the film has some, so only Reviews can have nothing to show.
  if (!own && reviews.length === 0) return tab === "reviews" ? <p className="max-w-[46ch] py-[22px] text-soft">No reviews yet</p> : null;

  return (
    <>
      {hasOrders && (
        <div className="flex justify-end border-b border-line">
          <Choice label="Newest" pressed={newestFirst} onPress={() => setNewestFirst(!newestFirst)} />
        </div>
      )}
      {own && <OwnFilmReview log={own} rewatch={rewatchIds(mine).has(own.id)} thanks={showsThanksReceived(ownLogs) ? thanks[own.id] : undefined} />}
      {ordered.map((review, at) =>
        blockedHere.includes(review.author) ? (
          // One line for the writer, where their first review was.
          ordered.findIndex((one) => one.author === review.author) === at && (
            <div key={review.id} className="border-b border-line py-[22px]">
              <p role="status" className="flex flex-wrap items-center gap-x-3 text-soft">
                You’ve blocked {review.author}.
                <button type="button" onClick={() => undoBlock(review.author)} className={undoClass}>
                  Undo
                </button>
              </p>
              {notUndone?.author === review.author && (
                <p role="alert" className="text-sm text-soft">
                  {notUndone.reason}
                </p>
              )}
            </div>
          )
        ) : (
          <FilmReview
            key={review.id}
            review={review}
            authorColor={colorOf(review.author)}
            // The database says so of its own reviews. The demo's made-up ones go by the made-up reader.
            followed={review.followed ?? reader?.following.includes(review.author)}
            account={account}
            onBlocked={() => setBlockedHere((all) => [...all, review.author])}
          />
        ),
      )}
      {next !== null && (
        <div className="mt-8 flex flex-col items-center gap-3">
          {failed && (
            <p role="alert" className="text-sm text-soft">
              {tab === "reviews" ? "More reviews didn’t load. Try again." : "More thoughts didn’t load. Try again."}
            </p>
          )}
          <Button variant="quiet" onClick={showMore} disabled={loading}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * One order of one tab of a film's reviews: the first page, which the server drew, and the pages after it.
 * "Show more" asks /api/v1/films/:filmId/reviews for the next one. `next` is null when there are no more.
 */
function useLaterPages(tmdbId: number | undefined, tab: ReviewTab, firstPage: ShownReview[], first: string | null, order?: "newest") {
  const [pages, setPages] = useState<{ reviews: ShownReview[]; next: string | null }>({ reviews: [], next: first });
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  // A writer followed or unfollowed since the page before can bring a review a second time. It is shown once.
  const reviews = useMemo(() => {
    const shown = new Set<string>();
    return [...firstPage, ...pages.reviews].filter((review) => !shown.has(review.id) && shown.add(review.id));
  }, [firstPage, pages.reviews]);

  async function showMore() {
    if (tmdbId === undefined || pages.next === null || state === "loading") return;
    setState("loading");
    try {
      const asked = new URLSearchParams({ tab, ...(order && { order }), after: pages.next });
      const response = await fetch(`/api/v1/films/${filmIdForTmdb(tmdbId)}/reviews?${asked}`);
      const page = reviewsAnswerSchema.parse(await response.json());
      setPages({ reviews: [...pages.reviews, ...page.reviews.map(toShownReview)], next: page.next });
      setState("idle");
    } catch {
      // No answer, or one that is not a page of reviews. What is on screen stays, and the press can be made again.
      setState("failed");
    }
  }

  return { reviews, next: pages.next, loading: state === "loading", failed: state === "failed", showMore };
}

type ChoiceProps = { label: string; pressed: boolean; onPress: () => void };

// The weight is the same pressed or not, so the row does not shift when the choice changes.
function Choice({ label, pressed, onPress }: ChoiceProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={`min-h-11 min-w-11 cursor-pointer text-sm underline-offset-4 transition-colors duration-150 ease-out hover:text-ink motion-reduce:transition-none ${
        pressed ? "text-ink underline decoration-ink" : "text-soft"
      }`}
    >
      {label}
    </button>
  );
}

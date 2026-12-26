import Link from "next/link";
import type { Route } from "next";
import { ReviewResponses, ThanksReceived } from "@/components/review-responses";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { MyAvatar } from "@/components/my-avatar";
import { PersonName } from "@/components/person-name";
import { ReviewMore } from "@/components/review-more";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import type { ShownReview } from "@/lib/films/types";
import type { MyLog } from "@/lib/logs/mine";

const articleClass = "grid grid-cols-[36px_minmax(0,1fr)] gap-x-3.5 border-b border-line py-[22px]";
const wordsClass = "mt-1.5 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]";
const readLinkClass =
  "flex min-h-11 items-center text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink";

type FilmReviewProps = {
  review: ShownReview;
  authorColor?: string;
  /** True when the reader follows the writer. Only that reader is ever shown it. */
  followed?: boolean;
  /**
   * The signed-in person's id, where reviews come from the database. With it the review has its menu: report
   * it, or block its writer. Left out for the demo's made-up reviews, which have nobody to report or block.
   */
  account?: string;
  /** Runs once the reader has blocked the writer from this review's menu. */
  onBlocked?: () => void;
};

/** One full review on a film page: who wrote it, their rating, when and how they saw it, and every word. */
export function FilmReview({ review, authorColor, followed = false, account, onBlocked }: FilmReviewProps) {
  const read = (
    <Link href={`/reviews/${review.id}` as Route} className={`${readLinkClass} text-sm`}>
      Read review
    </Link>
  );

  return (
    <article className={articleClass}>
      <Avatar name={review.author} color={authorColor} picture={pictureAddress(review.author, review.authorPicture)} />
      <div>
        {/* Not a paragraph: the menu at its end holds windows of its own. */}
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <PersonName name={review.author} hasPage={review.authorHasPage} className="font-bold" />
          {review.rating !== undefined && <Stars rating={review.rating} />}
          {/* The word the Follow button holds once it is pressed. It says why this review comes before newer ones. */}
          {followed && <span className="text-sm text-soft">Following</span>}
          {/* At the end of the line, and no taller than it. */}
          {account !== undefined && review.authorHasPage && (
            <span className="-mr-2 ml-auto flex">
              <ReviewMore account={account} review={review} small onBlocked={onBlocked} />
            </span>
          )}
        </div>
        <ReviewSeen review={review} />
        {/* A covered review keeps what a reader can say back hidden with its words. */}
        <ReviewText
          review={review}
          className={wordsClass}
          after={
            <ReviewResponses review={review} className="mt-1.5">
              {read}
            </ReviewResponses>
          }
          whileCovered={<p className="flex">{read}</p>}
        />
      </div>
    </article>
  );
}

type OwnFilmReviewProps = {
  /** One of the reader's own logs, with a published review. */
  log: MyLog;
  rewatch: boolean;
  /** Who thanked them for it. Only its writer is shown this. */
  thanks: string[] | undefined;
};

/** The reader's own review, on top of a film's reviews. It has who thanked them where the others have what a reader can say back. */
export function OwnFilmReview({ log, rewatch, thanks }: OwnFilmReviewProps) {
  return (
    <article className={articleClass}>
      <MyAvatar />
      <div>
        <p className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <b>You</b>
          {log.rating !== undefined && <Stars rating={log.rating} />}
        </p>
        <ReviewSeen review={{ ...log, rewatch }} />
        {/* Review text is always rendered as text, never as HTML. */}
        <p className={wordsClass}>{log.text}</p>
        <ThanksReceived names={thanks} className="mt-2.5" />
        <p className="flex text-sm">
          <Link href={`/reviews/${log.id}` as Route} className={readLinkClass}>
            Read review
          </Link>
        </p>
      </div>
    </article>
  );
}

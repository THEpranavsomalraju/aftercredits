import type { Metadata } from "next";
import { Suspense } from "react";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { MyReview } from "@/components/my-review";
import { PageTint } from "@/components/page-tint";
import { PersonName } from "@/components/person-name";
import { MoreReviews, ReviewLayout, ReviewLoading, reviewWordsClass } from "@/components/review-layout";
import { ReviewMore } from "@/components/review-more";
import { ReviewPager } from "@/components/review-pager";
import { FollowWriter, ReaderAndFilm, YouGaveIt } from "@/components/review-reader";
import { ReviewResponses } from "@/components/review-responses";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import { getReviewPage } from "@/lib/films/source";
import { toPickedFilm } from "@/lib/logs/log";
import { logsOfFilm } from "@/lib/logs/mine";
import { getMyAccount } from "@/lib/people/source";
import { getLogSurroundings, getStandInLogs } from "@/lib/logs/source";
import { firstName } from "@/lib/responses/model";
import { getThanksForMine } from "@/lib/responses/source";
import { openingLine } from "@/lib/reviews";
import { filmToSave } from "@/lib/saved/model";

export async function generateMetadata({ params }: PageProps<"/reviews/[id]">): Promise<Metadata> {
  const page = await getReviewPage((await params).id);
  // A review we do not have here may be one of the person's own, which only their browser knows.
  return { title: page ? `${page.review.author} on ${page.film.title}` : "Review" };
}

// One review on its own screen: the film it is about, who wrote it, every word, and what a reader can say back.
export default function ReviewPage({ params }: PageProps<"/reviews/[id]">) {
  return (
    // Which review this is depends on the address, which is only known per request.
    <Suspense fallback={<ReviewLoading />}>
      <ReviewDetail params={params} />
    </Suspense>
  );
}

async function ReviewDetail({ params }: Pick<PageProps<"/reviews/[id]">, "params">) {
  const { id } = await params;
  const page = await getReviewPage(id);
  // Not a published review we know. The person's own logs live in their browser, so the browser looks there
  // for it, and says so when it is not there either.
  if (!page) return <MyReview id={id} around={await getLogSurroundings()} thanks={(await getThanksForMine())[id]} />;

  const { review, film, author, tab, filmReviewCount, filmReviews, reader, moreFromWriter } = page;
  const filmRef = { filmId: film.id, tmdbId: film.tmdbId };
  const standIn = logsOfFilm(await getStandInLogs(), filmRef);
  // With it the review has its menu. The demo's made-up reviews have nobody to report or block.
  const account = review.authorHasPage ? await getMyAccount() : undefined;

  return (
    <>
      {/* The page keeps the quiet wash of the film's color. The poster is the only picture on it. */}
      <PageTint color={film.accent} />

      <ReviewLayout
        film={{ ...film, href: `/films/${film.id}` }}
        underFilm={<ReaderAndFilm film={filmRef} standIn={standIn} toLog={toPickedFilm(film)} toSave={filmToSave(film)} />}
      >
        <div className="flex items-center gap-3.5">
          <Avatar name={review.author} color={author?.color} size="large" picture={pictureAddress(review.author, review.authorPicture)} />
          <h1 className="mr-auto min-w-0 text-[clamp(26px,3vw,34px)] leading-[1.1] font-bold tracking-[-0.02em] wrap-anywhere">
            <span className="sr-only">Review of {film.title} by </span>
            <PersonName name={review.author} hasPage={review.authorHasPage} />
          </h1>
          <FollowWriter name={review.author} following={reader?.following.includes(review.author) ?? false} />
        </div>

        {/* Their rating, and the reader's beside it when the reader has one. */}
        {/* Not a paragraph: the menu at its end holds windows of its own. */}
        <div className="mt-[22px] flex min-h-9 flex-wrap items-center gap-x-[18px] gap-y-1.5">
          {/* A writer who did not finish the film may have left it unrated. */}
          {review.rating !== undefined && (
            <span className="flex text-2xl">
              <Stars rating={review.rating} />
            </span>
          )}
          {/* On a narrow phone the three do not fit one line. The reader's rating then has the second line, not the menu. */}
          <span className="flex empty:hidden max-[399px]:order-last max-[399px]:basis-full">
            <YouGaveIt film={filmRef} standIn={standIn} />
          </span>
          {/* The things done rarely, at the end of the line and out of the way of the name. */}
          {account !== undefined && (
            <span className="-mr-2 ml-auto flex">
              <ReviewMore account={account} review={review} small />
            </span>
          )}
        </div>
        <ReviewSeen review={review} className="mt-1.5" />

        {/* Line breaks the writer typed are kept. A covered review keeps what a reader can say back hidden with its words. */}
        <ReviewText
          key={review.id}
          review={review}
          className={reviewWordsClass}
          coverClassName="mt-6"
          after={<ReviewResponses review={review} place="page" className="mt-[30px]" />}
        />

        <ReviewPager
          film={{ id: film.id, title: film.title }}
          current={review.id}
          tab={tab}
          count={filmReviewCount}
          reader={reader}
          // Only the opening words go to the browser, and never those of a review that is marked as a spoiler.
          reviews={filmReviews.map((one) => ({ id: one.id, author: one.author, rating: one.rating, opening: openingLine(one) }))}
        />

        <MoreReviews
          heading={`More from ${firstName(review.author)}`}
          reviews={moreFromWriter.map(({ review: other, film: otherFilm }) => ({
            id: other.id,
            film: otherFilm,
            rating: other.rating,
            opening: openingLine(other),
          }))}
        />
      </ReviewLayout>
    </>
  );
}

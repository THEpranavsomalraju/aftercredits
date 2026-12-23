import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Appreciations } from "@/components/appreciations";
import { Avatar } from "@/components/avatar";
import { Backdrop } from "@/components/backdrop";
import { MyReview } from "@/components/my-review";
import { buttonClass } from "@/components/button";
import { PageTint } from "@/components/page-tint";
import { Poster } from "@/components/poster";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import { getReviewPage } from "@/lib/films/source";
import { getSaidAboutMine } from "@/lib/appreciations/source";
import { formatCount } from "@/lib/format";
import { getLogSurroundings } from "@/lib/logs/source";

export async function generateMetadata({ params }: PageProps<"/reviews/[id]">): Promise<Metadata> {
  const page = await getReviewPage((await params).id);
  // A review we do not have here may be one of the person's own, which only their browser knows.
  return { title: page ? `${page.review.author} on ${page.film.title}` : "Review" };
}

// One review on its own screen: the film it is about, who wrote it, and every word.
export default function ReviewPage({ params }: PageProps<"/reviews/[id]">) {
  return (
    // Which review this is depends on the address, which is only known per request.
    <Suspense fallback={<ReviewLoading />}>
      <ReviewDetail params={params} />
    </Suspense>
  );
}

const columnClass = "mx-auto w-full max-w-[720px] px-4";

async function ReviewDetail({ params }: Pick<PageProps<"/reviews/[id]">, "params">) {
  const { id } = await params;
  const page = await getReviewPage(id);
  // Not a published review we know. The person's own logs live in their browser, so the browser looks there
  // for it, and says so when it is not there either.
  if (!page) return <MyReview id={id} around={await getLogSurroundings()} said={(await getSaidAboutMine())[id]} />;

  const { review, film, author, filmReviewCount } = page;
  const filmPage = `/films/${film.id}` as Route;

  return (
    <main className="pb-20">
      <PageTint color={film.accent} />

      <div className="relative isolate">
        {film.backdrop && <Backdrop src={film.backdrop} />}

        <article className={`${columnClass} pt-[clamp(32px,8vw,104px)]`}>
          {/* The film this review is about. */}
          <div className="grid grid-cols-[clamp(72px,14vw,104px)_minmax(0,1fr)] items-end gap-x-5">
            <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="104px" href={filmPage} />
            <p className="pb-1">
              <Link href={filmPage} className="text-lg leading-snug font-semibold hover:underline">
                {film.title}
              </Link>
              {/* Not gray: this line sits over the still, which can be bright. */}
              <span className="block text-sm text-ink">
                {film.year}, directed by {film.director}
              </span>
            </p>
          </div>

          <h1 className="mt-9 flex items-center gap-3 text-[clamp(26px,4.4vw,38px)] leading-tight font-bold tracking-tight">
            <Avatar name={review.author} color={author?.color} size="large" />
            <span>{review.author}</span>
          </h1>
          {review.rating !== undefined && (
            <p className="mt-3 text-2xl">
              <Stars rating={review.rating} />
            </p>
          )}
          <ReviewSeen review={review} className="mt-1.5" />

          {/* Line breaks the writer typed are kept. */}
          <ReviewText
            review={review}
            className="mt-6 max-w-[65ch] font-read text-[clamp(18px,2.2vw,21px)] leading-[1.65] text-pretty whitespace-pre-line [overflow-wrap:anywhere]"
            coverClassName="mt-4"
          />

          <Appreciations review={review} className="mt-4" />

          <p className="mt-9 border-t border-line pt-6">
            <Link href={filmPage} className={buttonClass("white")}>
              {filmReviewCount > 1 ? `All ${formatCount(filmReviewCount)} reviews of ${film.title}` : `Go to ${film.title}`}
            </Link>
          </p>
        </article>
      </div>
    </main>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function ReviewLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the review" className={`${columnClass} pt-[clamp(32px,8vw,104px)] pb-20`}>
      <div className="aspect-[2/3] w-[clamp(72px,14vw,104px)] rounded-poster bg-raised" />
      <div className="mt-9 h-10 w-52 max-w-[70%] rounded-button bg-raised" />
      <div className="mt-6 h-60 rounded-button bg-raised" />
    </main>
  );
}

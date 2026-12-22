import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import type { Route } from "next";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { LovedCarousel } from "@/components/loved-carousel";
import { Poster } from "@/components/poster";
import { ReviewPreview } from "@/components/review-preview";
import { Stars } from "@/components/star-rating";
import { getHomeFeed } from "@/lib/home/source";

// The home page: what the people you follow love, what they just watched, and what they wrote.
export default function Home() {
  return (
    <Suspense fallback={<HomeLoading />}>
      <HomeFeed />
    </Suspense>
  );
}

async function HomeFeed() {
  const feed = await getHomeFeed();
  const colorOf = (name: string) => feed.people.find((person) => person.name === name)?.color;

  if (feed.loved.length === 0) return <HomeEmpty />;

  return (
    <main className="pb-16">
      <LovedCarousel
        heading={feed.followsAnyone ? "Loved by people you follow" : "Loved this week"}
        items={feed.loved}
        people={feed.people}
      />

      <div className="mx-auto w-full max-w-[1120px] px-4">
        <section className="mt-[52px]">
          <div className="mb-3.5 flex items-center justify-between gap-3">
            <h2 className="text-xl leading-tight font-semibold">Friends just watched</h2>
            <Link
              href="/people"
              className="flex min-h-11 items-center text-sm text-soft transition-colors duration-150 ease-out hover:text-ink"
            >
              Find people
            </Link>
          </div>

          {feed.justWatched.length > 0 ? (
            <div className="grid auto-cols-[clamp(124px,17vw,168px)] grid-flow-col gap-3.5 overflow-x-auto px-0.5 pt-0.5 pb-3.5 [scrollbar-color:var(--line)_transparent] [scrollbar-width:thin]">
              {feed.justWatched.map(({ review, film }) => (
                <div key={review.id} style={{ "--accent": film.accent } as CSSProperties}>
                  <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="(max-width: 640px) 40vw, 180px" href={`/films/${film.id}` as Route} />
                  <p className="mt-2 flex items-center gap-2 overflow-hidden text-sm whitespace-nowrap">
                    <Avatar name={review.author} color={colorOf(review.author)} size="small" />
                    <span className="truncate">{review.author}</span>
                  </p>
                  <p className="mt-1 text-sm">
                    <Stars rating={review.rating} />
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <>
              <p className="text-soft">Follow a few people to see what they watch.</p>
              <Link href="/people" className={`${buttonClass("quiet")} mt-3`}>
                Find people
              </Link>
            </>
          )}
        </section>

        {feed.reviews.length > 0 && (
          <section className="mt-[52px]">
            <h2 className="text-xl leading-tight font-semibold">Reviews from people you follow</h2>
            {feed.reviews.map((entry) => (
              <ReviewPreview key={entry.review.id} {...entry} />
            ))}
          </section>
        )}
      </div>
    </main>
  );
}

/** Shown when there is nothing to put on the page yet. It points at the two ways to fill it. */
function HomeEmpty() {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">Nothing to show yet</h1>
      <p className="max-w-[46ch] text-soft">
        This page fills with films the people you follow love. Find some films, or find some people.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-3">
        <Link href="/films" className={buttonClass("white")}>
          Browse films
        </Link>
        <Link href="/people" className={buttonClass("quiet")}>
          Find people
        </Link>
      </div>
    </main>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function HomeLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the home page" className="pt-4">
      <div className="mx-auto h-8 w-64 max-w-[70%] rounded-button bg-raised" />
      <div className="flex justify-center gap-[18px] overflow-hidden pt-[30px] pb-[34px]">
        {[0, 1, 2, 3, 4].map((box) => (
          <div key={box} className="aspect-[2/3] w-[clamp(176px,23vw,258px)] flex-none rounded-poster bg-raised" />
        ))}
      </div>
    </main>
  );
}

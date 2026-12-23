import Link from "next/link";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { JustWatched } from "@/components/just-watched";
import { LovedCarousel } from "@/components/loved-carousel";
import { HomeReviews } from "@/components/home-reviews";
import { ReviewPreview } from "@/components/review-preview";
import { SetUpProfileLine } from "@/components/set-up-profile-line";
import { getHomeFeed } from "@/lib/home/source";

// The home page: what the people you follow love, what they just watched, and what they wrote.
export default function Home() {
  return (
    <>
      {/* Only for a person who has not chosen a username yet. */}
      <SetUpProfileLine className="mx-auto w-full max-w-[1120px] px-4 pb-2 text-center" />
      <Suspense fallback={<HomeLoading />}>
        <HomeFeed />
      </Suspense>
    </>
  );
}

async function HomeFeed() {
  const feed = await getHomeFeed();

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
            <JustWatched entries={feed.justWatched} people={feed.people} />
          ) : (
            <p className="text-soft">Nobody you follow has logged a film yet.</p>
          )}
        </section>

        {feed.reviews.length > 0 && (
          <section className="mt-[52px]">
            <h2 className="text-xl leading-tight font-semibold">Reviews from people you follow</h2>
            <HomeReviews
              entries={feed.reviews.map((entry) => ({
                id: entry.review.id,
                author: entry.review.author,
                preview: <ReviewPreview {...entry} />,
              }))}
            />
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
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">Nothing here yet</h1>
      <p className="max-w-[46ch] text-soft">
        Films loved by people you follow turn up here.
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

import Link from "next/link";
import { Suspense } from "react";
import { buttonClass } from "@/components/button";
import { FriendsStrip } from "@/components/friends-strip";
import { LovedCarousel } from "@/components/loved-carousel";
import { HomeReviews } from "@/components/home-reviews";
import { quietAction } from "@/components/profile-parts";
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

  if (feed.loved.length === 0 && feed.friends.length === 0) return <HomeEmpty />;

  return (
    <main className="pb-16">
      {feed.loved.length > 0 && (
        <LovedCarousel
          heading={feed.followsAnyone ? "Loved by people you follow" : "Loved this week"}
          items={feed.loved}
          people={feed.people}
        />
      )}

      <div className="mx-auto w-full max-w-[1120px] px-4">
        {/* Left out for a person who follows nobody. The whole of it, by day, is on People. */}
        {feed.friends.length > 0 && (
          <section aria-labelledby="friends-watched" className={feed.loved.length > 0 ? "mt-[52px]" : "mt-7"}>
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <h2 id="friends-watched" className="text-xl leading-tight font-semibold">
                Friends just watched
              </h2>
              <Link href="/people" className={quietAction}>
                People
              </Link>
            </div>
            <FriendsStrip watches={feed.friends} real={feed.friendsReal} />
          </section>
        )}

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

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/button";
import { DoubleBillsSection } from "@/components/double-bills-section";
import { FavouritesSection } from "@/components/favourites-section";
import { DeleteAccount } from "@/components/delete-account";
import { DownloadData } from "@/components/download-data";
import { ListsSection } from "@/components/lists-section";
import { LogsLeftHere } from "@/components/logs-left-here";
import { OnTheRecord } from "@/components/on-the-record";
import { HideScoresSwitch } from "@/components/hide-scores-switch";
import { ImportLine } from "@/components/import-line";
import { ProfileCounts } from "@/components/profile-counts";
import { ProfileHeader } from "@/components/profile-header";
import { RecentLogs } from "@/components/recent-logs";
import { WantToWatchSection } from "@/components/want-to-watch-section";
import { WhereKept } from "@/components/where-kept";
import { PlayMyOwnTaste } from "@/components/taste-story";
import { YouOnFilmSection, YouOnFilmLoading } from "@/components/you-on-film-section";
import { YourLog } from "@/components/your-log";
import { getLogSurroundings, getMyFollowingCount } from "@/lib/logs/source";

export const metadata: Metadata = { title: "Profile" };

// Your own profile: how much you have logged, and every film in your log.
export default function ProfilePage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16">
      <ProfileHeader />
      <Suspense fallback={<ProfileLoading />}>
        <ProfileBody />
      </Suspense>

      <section className="mt-14 max-w-[760px]">
        <h2 className="text-xl leading-tight font-semibold">Scores</h2>
        <HideScoresSwitch />
      </section>

      <section aria-labelledby="your-data" className="mt-14 max-w-[760px]">
        <h2 id="your-data" className="text-xl leading-tight font-semibold">
          Your data
        </h2>
        {/* The line waits until it is known whether the card comes with it, so the two arrive in one pass. */}
        <WhereKept />
        <LogsLeftHere className="mt-4 mb-4" />
        <p className="mt-2 max-w-[52ch] text-soft">
          The download is one zip of your log and reviews, Want to watch and your lists, in files other tools can
          read. Private logs and private reviews are in it.
        </p>
        {/* The button waits for the logs, so a press always gets all of them. */}
        <Suspense
          fallback={
            <Button variant="quiet" disabled className="mt-4">
              Download everything
            </Button>
          }
        >
          <DownloadMyData />
        </Suspense>
        <DeleteAccount />
      </section>

      <form action="/auth/sign-out" method="post" className="mt-14">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
      <p className="mt-4 text-sm text-soft"><Link href="/promises" className="tap-room underline decoration-line underline-offset-4 hover:text-ink">What you can count on</Link></p>
    </main>
  );
}

// The person's own logs are read in their browser (lib/logs/store.ts), so everything about them
// here is drawn by client components. The server hands them what only it knows.
async function ProfileBody() {
  const [around, following] = await Promise.all([getLogSurroundings(), getMyFollowingCount()]);

  return (
    <>
      <ProfileCounts around={around} following={following} />
      <ImportLine />
      <PlayMyOwnTaste around={around} />

      {/* Who the person is, at a glance: what they watched lately, then what they love. The long lists come after. */}
      <RecentLogs around={around} />
      <FavouritesSection />
      {/* Its own wait, because it reads the whole log on the server and the rest of the page does not. */}
      <Suspense fallback={<YouOnFilmLoading />}>
        <YouOnFilmSection />
      </Suspense>
      <DoubleBillsSection />
      <OnTheRecord around={around} />
      <WantToWatchSection />
      <ListsSection />
      <YourLog around={around} />
    </>
  );
}

async function DownloadMyData() {
  return <DownloadData around={await getLogSurroundings()} />;
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function ProfileLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your profile">
      <div className="mt-3 h-5 w-56 max-w-[70%] rounded-button bg-raised" />
      <div className="mt-10 h-6 w-24 rounded-button bg-raised" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="mt-2.5 h-[60px] max-w-[760px] rounded-button bg-raised" />
      ))}
    </div>
  );
}

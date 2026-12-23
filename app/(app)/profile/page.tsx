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
import { ImportFirst, ImportLast } from "@/components/import-place";
import { WhenOnTheRecordHasEntries, WhenWantToWatchHasFilms } from "@/components/left-out-while-empty";
import { ProfileCounts } from "@/components/profile-counts";
import { ProfileHeader } from "@/components/profile-header";
import { RecentLogs } from "@/components/recent-logs";
import { WantToWatchSection } from "@/components/want-to-watch-section";
import { WhereKept } from "@/components/where-kept";
import { PlayMyOwnTaste } from "@/components/taste-story";
import { YouOnFilmSection, YouOnFilmLoading } from "@/components/you-on-film-section";
import { YourLog } from "@/components/your-log";
import { getMyImportRecorded } from "@/lib/import/recorded";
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
      </section>

      {/* Last, once the person has imported. Until then the way in is first (see ProfileBody). */}
      <Suspense>
        <ImportAtTheBottom />
      </Suspense>

      <form action="/auth/sign-out" method="post" className="mt-14">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
      {/* The very last control, under Sign out: never above a person's films, and never beside the download. */}
      <DeleteAccount />
      <p className="mt-4 text-sm text-soft"><Link href="/promises" className="tap-room underline decoration-line underline-offset-4 hover:text-ink">What you can count on</Link></p>
    </main>
  );
}

// The person's own logs are read in their browser (lib/logs/store.ts), so everything about them
// here is drawn by client components. The server hands them what only it knows.
async function ProfileBody() {
  const [around, following, importRecorded] = await Promise.all([getLogSurroundings(), getMyFollowingCount(), getMyImportRecorded()]);

  return (
    <>
      <ProfileCounts around={around} following={following} />
      {/* First for a person with no films, or who has never imported. Gone from here once an import is on record. */}
      <ImportFirst recorded={importRecorded} />
      {/* One button, or one line, about the profile as a whole, so it stays with the name. */}
      <PlayMyOwnTaste around={around} />
      {/*
        The card is the profile's own piece, so it leads, and never sits between two of the owner's sections.
        Its own wait, because it reads the whole log on the server and the rest of the page does not.
      */}
      <Suspense fallback={<YouOnFilmLoading />}>
        <YouOnFilmSection />
      </Suspense>

      {/* The order is the owner's (#271). A section with nothing in it and nothing to start is left out. */}
      <RecentLogs around={around} />
      <FavouritesSection />
      <WhenWantToWatchHasFilms>
        <WantToWatchSection />
      </WhenWantToWatchHasFilms>
      <ListsSection />
      <DoubleBillsSection />
      <WhenOnTheRecordHasEntries>
        <OnTheRecord around={around} />
      </WhenOnTheRecordHasEntries>
      <YourLog around={around} />
    </>
  );
}

async function ImportAtTheBottom() {
  return <ImportLast recorded={await getMyImportRecorded()} />;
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

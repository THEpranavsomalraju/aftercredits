import type { Metadata } from "next";
import { Suspense } from "react";
import { DoubleBillsSection } from "@/components/double-bills-section";
import { FavouritesSection } from "@/components/favourites-section";
import { ImportFirst } from "@/components/import-place";
import { WhenOnTheRecordHasEntries, WhenWantToWatchHasFilms } from "@/components/left-out-while-empty";
import { ListsSection } from "@/components/lists-section";
import { LogYears } from "@/components/log-years";
import { OnTheRecord } from "@/components/on-the-record";
import { RecentLogs } from "@/components/recent-logs";
import { WantToWatchRow } from "@/components/want-to-watch-section";
import { getMyImportRecorded } from "@/lib/import/recorded";
import { getLogSurroundings } from "@/lib/logs/source";

export const metadata: Metadata = { title: "Profile" };

// The sections of a person's own profile, beside the side column (see the layout).
export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfileLoading />}>
      <ProfileSections />
    </Suspense>
  );
}

// The person's own logs are read in their browser (lib/logs/store.ts), so everything about them
// here is drawn by client components. The server hands them what only it knows.
async function ProfileSections() {
  const [around, importRecorded] = await Promise.all([getLogSurroundings(), getMyImportRecorded()]);

  return (
    <>
      {/* First for a person with no films, or who has never imported. Once an import is on record its controls are on the Account screen. */}
      <ImportFirst recorded={importRecorded} />

      {/* The order is the owner's (#271, #291). A section with nothing in it and nothing to start is left out. */}
      <RecentLogs around={around} />
      {/* Here on a phone. A wide screen has them in the side column, and this draws nothing. */}
      <FavouritesSection place="row" />
      <WhenWantToWatchHasFilms>
        <WantToWatchRow />
      </WhenWantToWatchHasFilms>
      <ListsSection />
      <DoubleBillsSection around={around} />
      <WhenOnTheRecordHasEntries>
        <OnTheRecord around={around} />
      </WhenOnTheRecordHasEntries>
      <LogYears around={around} />
    </>
  );
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function ProfileLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your profile">
      <div className="h-7 w-44 rounded-button bg-raised" />
      <div className="mt-3.5 h-[240px] rounded-button bg-raised" />
      <div className="mt-11 h-7 w-24 rounded-button bg-raised" />
      <div className="mt-3.5 h-[84px] rounded-button bg-raised" />
    </div>
  );
}

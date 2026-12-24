import type { Metadata } from "next";
import { Suspense } from "react";
import { FollowingScreen } from "@/components/following-screen";
import { BackToProfile } from "@/components/profile-parts";
import { getFollowingScreen } from "@/lib/people/source";

export const metadata: Metadata = { title: "Following" };

// Who the person follows, beside the profile's side column. It is their own list and nobody else's: no page
// and no route shows who another person follows, or who follows anyone.
export default function ProfileFollowingPage() {
  return (
    <>
      <BackToProfile />
      {/* Who is reading is only known per request. */}
      <Suspense fallback={<FollowingLoading />}>
        <Following />
      </Suspense>
    </>
  );
}

async function Following() {
  return <FollowingScreen {...(await getFollowingScreen())} />;
}

function FollowingLoading() {
  return (
    <div aria-busy="true" aria-label="Loading who you follow" className="mt-3">
      <div className="h-9 w-40 rounded-button bg-raised" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
      ))}
    </div>
  );
}

import type { Metadata } from "next";
import { BackToProfile } from "@/components/profile-parts";
import { WantToWatchSection } from "@/components/want-to-watch-section";

export const metadata: Metadata = { title: "Want to watch" };

// The whole of Want to watch, beside the profile's side column: every film saved, the order, and "Pick one for tonight".
export default function ProfileWantToWatchPage() {
  return (
    <>
      <BackToProfile />
      <WantToWatchSection />
    </>
  );
}

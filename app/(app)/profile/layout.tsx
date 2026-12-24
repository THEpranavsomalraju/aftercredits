import { Suspense } from "react";
import { CardOrLine } from "@/components/card-did-not-draw";
import { FavouritesSection } from "@/components/favourites-section";
import { ProfileCounts } from "@/components/profile-counts";
import { ProfileHeader } from "@/components/profile-header";
import { YouOnFilmLoading, YouOnFilmSection } from "@/components/you-on-film-section";
import { getLogSurroundings } from "@/lib/logs/source";
import { getMyFollowingCount } from "@/lib/people/source";

// The person's own profile, in two columns on a wide screen. The side column has who they are, "Me on film",
// "Edit profile" and "Account", and their favourites. It stays put while the other column scrolls, and scrolls by
// itself in a window too short for it. Beside it is one of the profile's screens, each at its own address: the
// sections (/profile), the whole log (/profile/log), Want to watch (/profile/want-to-watch) and Account
// (/profile/account) and who they follow (/profile/following). A layout is not drawn again from screen to screen, so the side column never moves.
//
// On a phone it is one column: the header, compact, then the screen. The favourites are then a row among the
// sections (see the profile's page), and the screens that open show the header only.
export default function ProfileLayout({ children }: LayoutProps<"/profile">) {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-x-14">
      <div className="profile-side">
        <ProfileHeader
          counts={
            <Suspense fallback={<div aria-hidden="true" className="mt-2.5 h-5 w-48 rounded-button bg-raised" />}>
              <Counts />
            </Suspense>
          }
          meOnFilm={
            // Its own wait, because it reads the whole log on the server and the rest of the page does not.
            // And its own failure: whatever of the card cannot be read or drawn, the rest of the profile shows (#285).
            <CardOrLine>
              <Suspense fallback={<YouOnFilmLoading />}>
                <YouOnFilmSection />
              </Suspense>
            </CardOrLine>
          }
        />
        <FavouritesSection place="side" />
      </div>
      {/* The first thing in the column starts level with the person's mark. */}
      <div className="min-w-0 max-lg:mt-9 lg:*:first:mt-0 max-lg:*:first:mt-0">{children}</div>
    </main>
  );
}

async function Counts() {
  const [around, following] = await Promise.all([getLogSurroundings(), getMyFollowingCount()]);
  return <ProfileCounts around={around} following={following} />;
}

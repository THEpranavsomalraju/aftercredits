import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FavouritesOf } from "@/components/favourites-section";
import { ListRows } from "@/components/lists-section";
import { PersonForVisitorsProfile, PersonLoading, type PersonForVisitorsOnPage } from "@/components/person-profile";
import { PersonReviews } from "@/components/person-reviews";
import { SectionHead, sectionClass } from "@/components/profile-parts";
import { RecentLogsRow } from "@/components/recent-logs";
import { joinAddress } from "@/lib/auth/paths";
import { PERSON_REVIEWS_SHOWN, PROFILE_RECENT_LOGS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { listsForVisitors } from "@/lib/lists/public";
import { recentLogsForVisitors, reviewsForVisitors } from "@/lib/people/public";
import { personAddress } from "@/lib/people/shown";
import { getPersonForVisitors } from "@/lib/people/source";

/** The page's name in the browser's tab. The same for every username nobody has, as the page is. */
export async function generateMetadata({ params }: PageProps<"/visitor/people/[username]">): Promise<Metadata> {
  const read = await getPersonForVisitors((await params).username);
  return { title: read && "person" in read ? `${read.person.displayName} (@${read.person.username})` : "Person not found" };
}

// The public parts of a person's profile, for a visitor who is not signed in (#297). The address is /@username:
// the sign-in gate hands a signed-out visitor's request here (proxy.ts), and a signed-in person's goes to
// app/(app)/people/[username] as it always did.
export default function VisitorPersonPage({ params }: PageProps<"/visitor/people/[username]">) {
  return (
    // Who this is, is only known per request.
    <Suspense fallback={<PersonLoading />}>
      <Person params={params} />
    </Suspense>
  );
}

async function Person({ params }: Pick<PageProps<"/visitor/people/[username]">, "params">) {
  const { username } = await params;
  return <PersonForVisitorsProfile username={username}>{(person) => <PublicSections {...person} />}</PersonForVisitorsProfile>;
}

/**
 * The sections of a person's public page, in the order of the signed-in one: "Recently watched", their
 * favourites (here on a phone), the newest reviews they published, and the lists they let others read. A section
 * with nothing in it is left out.
 *
 * NEVER HERE: how many films they logged, their log by year or the whole of it, "You and them", their card, and
 * anything said back to a review. Each needs an account, and none of them is read. Double bills are not here
 * either: they are still kept in their owner's browser, so no server can show them.
 */
async function PublicSections({ person, favourites }: PersonForVisitorsOnPage) {
  const { username } = person;
  const [recent, reviews, lists] = await Promise.all([
    recentLogsForVisitors(username, PROFILE_RECENT_LOGS),
    reviewsForVisitors(username, PERSON_REVIEWS_SHOWN),
    listsForVisitors(username),
  ]);
  // Each read asks again whether there is such a person. Null is a username given up since the page began.
  if (recent === null || reviews === null || lists === null) notFound();

  const nothing = recent.length === 0 && reviews.length === 0 && lists.length === 0 && favourites.length === 0;

  return (
    <>
      {/* No film here is a link: a film's page needs an account. */}
      <RecentLogsRow logs={recent} />
      {/* Here on a phone. A wide screen has them in the side column, and this draws nothing. */}
      <FavouritesOf favourites={favourites} place="row" linked={false} />
      <PersonReviews username={username} start={{ reviews, next: null }} visitor />

      {lists.length > 0 && (
        <section aria-labelledby="lists" className={sectionClass}>
          <SectionHead id="lists" title="Lists" note={lists.length > 1 ? formatCount(lists.length) : undefined} />
          <ListRows lists={lists} by={username} />
        </section>
      )}

      {nothing && <p className="max-w-[46ch] text-soft">Nothing here yet</p>}

      <p className={`${sectionClass} max-w-[62ch] text-sm text-soft`}>
        Log, rate and review films. No popularity contest, no ads.{" "}
        <Link
          href={joinAddress(personAddress(username))}
          prefetch={false}
          className="tap-room font-semibold text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink"
        >
          Create account
        </Link>
      </p>
    </>
  );
}

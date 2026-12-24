import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FavouritesOf } from "@/components/favourites-section";
import { ListRows } from "@/components/lists-section";
import { LogYearsGrid } from "@/components/log-years";
import Link from "next/link";
import { PersonLoading, PersonProfile, type PersonOnPage } from "@/components/person-profile";
import { PersonReviews } from "@/components/person-reviews";
import { quietAction, SectionHead, sectionClass } from "@/components/profile-parts";
import { RecentLogsRow } from "@/components/recent-logs";
import { YouAndThem } from "@/components/you-and-them";
import { PERSON_REVIEWS_SHOWN, PROFILE_RECENT_LOGS, SHARED_FEW_FILMS } from "@/lib/config";
import { formatCount, formatFilmCount } from "@/lib/format";
import { overLimit } from "@/lib/limits";
import { publicListsOf } from "@/lib/lists/public";
import type { PublicList } from "@/lib/lists/wire";
import { logYearsOf, publicLogsOf, publicReviewsBy } from "@/lib/people/profile";
import { sharedPageWith, sharedWith } from "@/lib/people/shared";
import { personAddress, type SharedAnswer, type SharedFilm } from "@/lib/people/shown";
import { getPersonFor } from "@/lib/people/source";
import { firstName } from "@/lib/responses/model";

/** The page's name in the browser's tab. The same for everyone a reader may not be shown, as the page is. */
export async function generateMetadata({ params }: PageProps<"/people/[username]">): Promise<Metadata> {
  const read = await getPersonFor((await params).username);
  return { title: read && "person" in read ? `${read.person.displayName} (@${read.person.username})` : "Person not found" };
}

// Someone else's profile, at /@username (this folder is where that address is rewritten to: next.config.ts).
// For a signed-in person. A signed-out visitor at the same address is handed app/visitor/people/[username] (proxy.ts).
export default function PersonPage({ params }: PageProps<"/people/[username]">) {
  return (
    // Who this is, and whether this reader may be shown them, is only known per request.
    <Suspense fallback={<PersonLoading />}>
      <Person params={params} />
    </Suspense>
  );
}

async function Person({ params }: Pick<PageProps<"/people/[username]">, "params">) {
  const { username } = await params;
  return <PersonProfile username={username}>{(person) => <PersonSections {...person} />}</PersonProfile>;
}

/** Every list a person lets others read. A person has few (LISTS_MAX), so the pages are read one after another. */
async function everyPublicList(username: string, readerId: string): Promise<PublicList[] | null> {
  const every: PublicList[] = [];
  let after: string | undefined;
  do {
    const page = await publicListsOf(username, readerId, after);
    if (page === null) return null;
    every.push(...page.lists);
    after = page.next ?? undefined;
  } while (after !== undefined);
  return every;
}

/**
 * "You and them" for this reader: what the two both rated, and every such film when they are few enough to list.
 * Null when the reader may not be shown the person. "left out" is a reader who asked for it more often than one
 * account may ("people-shared"): the profile is complete without it.
 */
async function youAndThem(readerId: string, username: string): Promise<{ shared: SharedAnswer; few: SharedFilm[] | null } | "left out" | null> {
  if ((await overLimit("people-shared", readerId)) !== null) return "left out";
  const shared = await sharedWith(readerId, username);
  if (shared === null) return null;
  if (shared.total === 0 || shared.total > SHARED_FEW_FILMS) return { shared, few: null };
  const all = await sharedPageWith(readerId, username, 1);
  return all && { shared, few: all.films };
}

/**
 * The sections of someone else's profile: "You and them" first, drawn for this reader alone, then in the order
 * of a person's own: "Recently watched", their favourites
 * (here on a phone), the reviews they published, the lists they let others read, then their log as a row of
 * years. A section with nothing in it is left out. Their Want to watch, "On the record" and the owner's controls
 * are never here, and double bills are not yet: they are still kept in their owner's browser.
 */
async function PersonSections({ person, readerId, favourites }: PersonOnPage) {
  const { username } = person;
  const [between, recent, reviews, lists, years] = await Promise.all([
    youAndThem(readerId, username),
    publicLogsOf(readerId, username, { atMost: PROFILE_RECENT_LOGS }),
    publicReviewsBy(readerId, username, { atMost: PERSON_REVIEWS_SHOWN }),
    everyPublicList(username, readerId),
    logYearsOf(readerId, username),
  ]);
  // Each read asks again whether this reader may be shown the person. Null is a block made since the page began.
  if (between === null || recent === null || reviews === null || lists === null || years === null) notFound();

  const name = firstName(person.displayName);
  const logHref = personAddress(username, "log");
  const anyLogged = recent.logs.length > 0;

  return (
    <>
      {between !== "left out" && <YouAndThem username={username} name={name} {...between} />}
      {/* Newest first, and the logs with no watch day come last, so these are the newest that have one. */}
      <RecentLogsRow
        logs={recent.logs.filter((log) => log.watchedOn !== undefined).map((log) => ({ ...log, film: { ...log.film, href: `/films/${log.film.filmId}` } }))}
        logHref={logHref}
      />
      {/* Here on a phone. A wide screen has them in the side column, and this draws nothing. */}
      <FavouritesOf favourites={favourites} place="row" />
      <PersonReviews username={username} start={reviews} />

      {lists.length > 0 && (
        <section aria-labelledby="lists" className={sectionClass}>
          <SectionHead id="lists" title="Lists" note={lists.length > 1 ? formatCount(lists.length) : undefined} />
          <ListRows lists={lists} by={username} />
        </section>
      )}

      <section aria-labelledby="their-log" className={sectionClass}>
        <SectionHead
          id="their-log"
          title={`${name}’s log`}
          note={anyLogged && person.filmsLogged !== null ? formatFilmCount(person.filmsLogged) : undefined}
        >
          {anyLogged && (
            <Link href={logHref} className={quietAction}>
              Whole log
            </Link>
          )}
        </SectionHead>
        {anyLogged ? <LogYearsGrid years={years} logHref={logHref} /> : <p className="max-w-[46ch] text-soft">Nothing logged yet</p>}
      </section>
    </>
  );
}

import { connection } from "next/server";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EveryoneList, EveryoneOnHalation } from "@/components/everyone-list";
import { FollowingNames } from "@/components/following-names";
import { FollowsProvider } from "@/components/follows";
import { Lately } from "@/components/lately";
import { ThroughFilms, WrittenThisWeek } from "@/components/people-reached";
import { PeopleSearch } from "@/components/people-search";
import { quietAction, quietLink, SectionHead, sectionClass } from "@/components/profile-parts";
import { EVERYONE_ADDRESS, personAddress } from "@/lib/people/shown";
import { getPeoplePage } from "@/lib/people/source";

export const metadata: Metadata = { title: "People" };

const columns = "mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-x-14";

// The People page, in the profile's two columns (#297). The side column has the search for a person and the
// names the reader follows, in alphabetical order. Beside it is "Lately", what those people watched by day, and
// under it people reached through a film the reader loved. `?by=mara` narrows "Lately" to one of them.
// A link under the search leads to everyone on Halation, the newest account first, in place of "Lately"
// (`?show=everyone`, #367). A reader who follows nobody is shown the newest few of them without asking.
// Nobody is ranked by votes, followers or how much they wrote, and no such number is shown.
export default function PeoplePage({ searchParams }: PageProps<"/people">) {
  return (
    // Who is reading, and who the page is narrowed to, are only known per request.
    <Suspense fallback={<PeopleLoading />}>
      <People searchParams={searchParams} />
    </Suspense>
  );
}

async function People({ searchParams }: Pick<PageProps<"/people">, "searchParams">) {
  // Per request, so "this year" in the day headings below is read when the page is asked for and never at build.
  await connection();
  const { by: asked, show } = await searchParams;
  const page = await getPeoplePage(typeof asked === "string" ? asked : undefined, show === "everyone");
  const { following, by, lately, through, written, showsEveryone, everyone } = page;

  return (
    <FollowsProvider account={page.account}>
      <main className={columns}>
        <div className="people-side">
          <h1 className="text-4xl leading-tight font-bold tracking-tight">People</h1>
          <PeopleSearch />
          {/* Not on a copy of the site with no database, which has nobody. Pressed again, it goes back. */}
          {page.real && (
            <p className="mt-2">
              <Link
                href={showsEveryone ? "/people" : EVERYONE_ADDRESS}
                scroll={false}
                aria-current={showsEveryone ? "true" : undefined}
                className={showsEveryone ? `${quietLink} font-semibold text-ink` : quietLink}
              >
                Everyone on Halation
              </Link>
            </p>
          )}
          <FollowingNames following={following} by={by} everyone={showsEveryone} />
        </div>

        {/* The first thing in the column starts level with the heading. */}
        <div className="min-w-0 max-lg:mt-9 lg:pt-2.5 lg:*:first:mt-0 max-lg:*:first:mt-0">
          {showsEveryone ? (
            // Started again whenever the server read other people: someone joined, or a follow since.
            <EveryoneOnHalation key={everyoneKey(everyone.people)} start={everyone} />
          ) : following.length > 0 ? (
            <section aria-labelledby="lately">
              <SectionHead id="lately" title="Lately">
                {by && page.real && (
                  <Link href={personAddress(by.username)} className={quietAction}>
                    Their page
                  </Link>
                )}
              </SectionHead>
              {/* Started again whenever the server read other watches: another person, or a follow since. */}
              <Lately
                key={`${by?.username ?? ""} ${lately.watches[0]?.id ?? ""} ${lately.watches.length}`}
                start={lately}
                by={by?.username}
                real={page.real}
                thisYear={new Date().getUTCFullYear()}
              />
            </section>
          ) : (
            <>
              <p className="max-w-[52ch] text-soft">
                Follow someone and what they watch turns up here and on Home, and their reviews come first on a film. Nobody is told, and nothing is counted.
              </p>
              {everyone.people.length > 0 && (
                <section aria-labelledby="on-halation" className={sectionClass}>
                  <SectionHead id="on-halation" title="On Halation">
                    {everyone.more && (
                      <Link href={EVERYONE_ADDRESS} scroll={false} className={quietAction}>
                        Show all
                      </Link>
                    )}
                  </SectionHead>
                  <EveryoneList key={everyoneKey(everyone.people)} start={everyone} label="On Halation" />
                </section>
              )}
            </>
          )}
          <ThroughFilms groups={through} />
          <WrittenThisWeek watches={written} />
        </div>
      </main>
    </FollowsProvider>
  );
}

/** Changes when the server read other people, or the same people followed differently. */
function everyoneKey(people: { username: string; following: boolean }[]): string {
  return people.map((person) => `${person.username}${person.following ? "+" : ""}`).join(" ");
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function PeopleLoading() {
  return (
    <main aria-busy="true" aria-label="Loading people" className={columns}>
      <div>
        <h1 className="text-4xl leading-tight font-bold tracking-tight">People</h1>
        <div className="mt-4 h-11 rounded-button bg-raised" />
      </div>
      <div className="max-lg:mt-9 lg:pt-2.5">
        <div className="h-7 w-28 rounded-button bg-raised" />
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="mt-2.5 h-[76px] rounded-button bg-raised" />
        ))}
      </div>
    </main>
  );
}

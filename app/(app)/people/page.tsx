import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleSections } from "@/components/people-sections";
import { getPeoplePage } from "@/lib/people/source";

export const metadata: Metadata = { title: "People" };

// The People page: the people the viewer follows, then people whose taste is close to theirs.
// Nobody is ranked by votes, followers or how much they wrote, and no such number is shown.
export default function PeoplePage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">People</h1>
      <Suspense fallback={<PeopleLoading />}>
        <PeopleList />
      </Suspense>
    </main>
  );
}

async function PeopleList() {
  const { people, following, account } = await getPeoplePage();
  return <PeopleSections people={people} following={following} account={account} />;
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
function PeopleLoading() {
  return (
    <div aria-busy="true" aria-label="Loading people">
      <div className="mt-3 h-5 w-96 max-w-[80%] rounded-button bg-raised" />
      <div className="mt-8">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="mt-2.5 h-[132px] rounded-button bg-raised" />
        ))}
      </div>
    </div>
  );
}

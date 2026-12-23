import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import { Avatar } from "@/components/avatar";
import { buttonClass } from "@/components/button";
import { FollowButton } from "@/components/follow-button";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { PEOPLE_RECENT_FILMS } from "@/lib/config";
import { openingWords } from "@/lib/reviews";
import { reviewerFacts, type Reviewer } from "@/lib/people/reviewers";
import { getPeoplePage } from "@/lib/people/source";

export const metadata: Metadata = { title: "People" };

// The People page: reviewers worth following, ranked by how helpful others found their reviews.
// Taste matching (#51) does not exist yet, so nothing here claims to know the viewer's taste.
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
  const { reviewers, following } = await getPeoplePage();

  if (reviewers.length === 0) {
    return (
      <>
        <p className="mt-2.5 max-w-[46ch] text-soft">
          Nobody to show yet. This page will list the people whose reviews others found most helpful, so you can
          follow them.
        </p>
        <Link href="/films" className={`${buttonClass("quiet")} mt-4`}>
          Browse films
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="mt-2.5 max-w-[52ch] text-soft">
        The people whose reviews others found most helpful. Follow a few, and what they watch shows up on your home
        page.
      </p>
      <ul className="mt-8 border-t border-line">
        {reviewers.map((reviewer) => (
          <ReviewerRow
            key={reviewer.person.name}
            reviewer={reviewer}
            following={following.includes(reviewer.person.name)}
          />
        ))}
      </ul>
    </>
  );
}

/**
 * One person: who they are and how their reviews did, the opening words of
 * their most helpful review, the films they reviewed last, and a Follow button.
 */
function ReviewerRow({ reviewer, following }: { reviewer: Reviewer; following: boolean }) {
  const { person, mostHelpful, recent } = reviewer;

  return (
    <li className="grid gap-x-10 gap-y-4 border-b border-line py-6 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-start">
      <div>
        <div className="flex items-center gap-3">
          <Avatar name={person.name} color={person.color} size="large" />
          <div>
            <h2 className="text-lg leading-snug font-semibold">{person.name}</h2>
            <p className="text-sm text-soft tabular-nums">
              {reviewerFacts(reviewer.reviewCount, reviewer.helpfulCount)}
            </p>
          </div>
        </div>

        {/* The opening words of their most helpful review. Clicking them opens the whole review. */}
        <Link
          href={`/reviews/${mostHelpful.review.id}` as Route}
          className="mt-3.5 block max-w-[56ch] border-l-2 border-(--accent) pl-3 text-soft transition-colors duration-150 ease-out hover:text-ink"
          // The line beside the words takes the film's own color.
          style={{ "--accent": mostHelpful.film.accent } as CSSProperties}
        >
          {/* Read out before the words, which are also part of the link's name, so voice control can use what is on screen. */}
          <span className="sr-only">Read what {person.name} wrote: </span>
          {/* Review text is always rendered as text, never as HTML. One that gives away the plot shows a short line instead. */}
          <span className="line-clamp-2 font-read text-[17px] leading-normal [overflow-wrap:anywhere]">
            {openingWords(mostHelpful.review)}
          </span>
          <span className="mt-1 block text-sm">On {mostHelpful.film.title}</span>
        </Link>
      </div>

      {/* Always as wide as a full strip, so the posters line up from one person to the next. */}
      <ul
        aria-label={`Films ${person.name} reviewed lately`}
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${PEOPLE_RECENT_FILMS}, minmax(0, 68px))` }}
      >
        {recent.map(({ review, film }) => (
          // Stars take the film's own color.
          <li key={film.id} style={{ "--accent": film.accent } as CSSProperties}>
            <Poster
              title={film.title}
              year={film.year}
              src={film.poster}
              color={film.accent}
              sizes="68px"
              href={`/films/${film.id}` as Route}
            />
            <p className="mt-1.5 text-[13px] leading-none">
              <Stars rating={review.rating} />
            </p>
          </li>
        ))}
      </ul>

      <FollowButton name={person.name} following={following} />
    </li>
  );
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

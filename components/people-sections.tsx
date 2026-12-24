"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState, type CSSProperties } from "react";
import { Avatar } from "@/components/avatar";
import { FollowButton } from "@/components/follow-button";
import { PersonName } from "@/components/person-name";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { MATCH_MIN_SHARED_FILMS, PEOPLE_RECENT_FILMS } from "@/lib/config";
import { sendFollow } from "@/lib/people/account";
import { peopleSections, type PersonRow } from "@/lib/people/reviewers";
import { openingWords } from "@/lib/reviews";

type PeopleSectionsProps = {
  /** Everyone the page could show. */
  people: PersonRow[];
  /** The usernames the viewer follows as the page opens. */
  following: string[];
  /** The signed-in person's id, when their follows are kept in the account. Left out where a follow lives only in the page. */
  account?: string;
};

/**
 * The two lists on the People page: the people the viewer follows, and people they do not
 * follow whose taste is close to theirs. Following someone moves them to the first list.
 *
 * With `account`, a follow is saved through the follow routes: the row moves at once, and moves back with the
 * reason when the server refuses. Without it a follow is kept only in the page and is gone on reload.
 */
export function PeopleSections({ people, following: startsFollowing, account }: PeopleSectionsProps) {
  const [following, setFollowing] = useState(startsFollowing);
  // Why the last follow was not saved. Empty while there is nothing to say.
  const [problem, setProblem] = useState<string | null>(null);
  const lists = peopleSections(people, following);

  // The person whose button was just pressed. Their row is drawn again in the other list, so the keyboard is put back on it.
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => {
    if (moved !== null) document.querySelector<HTMLElement>(`[data-follow="${CSS.escape(moved)}"]`)?.focus();
  }, [moved, following]);

  function follow(name: string, on: boolean) {
    /** The list with this person in it or out of it. Made from the newest list, because an answer can come late. */
    const withThem = (list: string[], listed: boolean) => (listed ? [...list.filter((one) => one !== name), name] : list.filter((one) => one !== name));

    setMoved(name);
    setProblem(null);
    setFollowing((list) => withThem(list, on));
    if (account === undefined) return;

    void sendFollow(account, name, on).then((sent) => {
      if (sent.ok) return;
      // Not saved, so the row goes back to where it was, and the line says why.
      setFollowing((list) => withThem(list, !on));
      setProblem(sent.reason);
    });
  }

  const rows = (list: PersonRow[], isFollowing: boolean) => (
    <ul className="mt-3.5 border-t border-line">
      {list.map((row) => (
        <PersonListRow key={row.person.name} row={row} following={isFollowing} onFollow={(on) => follow(row.person.name, on)} />
      ))}
    </ul>
  );

  return (
    <>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-soft">
          {problem}
        </p>
      )}
      <section aria-labelledby="people-following" className="mt-8">
        <h2 id="people-following" className="text-xl leading-tight font-semibold">
          Following
        </h2>
        {lists.following.length > 0 ? rows(lists.following, true) : <p className="mt-2 text-soft">You’re not following anyone.</p>}
      </section>

      <section aria-labelledby="people-close" className="mt-[52px]">
        <h2 id="people-close" className="text-xl leading-tight font-semibold">
          Close to your taste
        </h2>
        {lists.close.length > 0 ? (
          rows(lists.close, false)
        ) : (
          <p className="mt-2 text-soft tabular-nums">Nobody yet. A match takes {MATCH_MIN_SHARED_FILMS} films you’ve both rated.</p>
        )}
      </section>
    </>
  );
}

/** One person: who they are and how close their taste is, the opening words of their newest review, the films they reviewed last, and a Follow button. */
function PersonListRow({ row, following, onFollow }: { row: PersonRow; following: boolean; onFollow: (on: boolean) => void }) {
  const { person, match, latest, recent } = row;

  return (
    <li className="grid gap-x-10 gap-y-4 border-b border-line py-6 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-start">
      <div>
        <div className="flex items-center gap-3">
          <Avatar name={person.name} color={person.color} size="large" />
          <div>
            <h3 className="text-lg leading-snug font-semibold">
              <PersonName name={person.name} hasPage={person.hasPage} />
            </h3>
            {/* Gray, like every figure that is not the Your taste score. */}
            {match !== null && <p className="text-sm text-soft tabular-nums">{match}% match</p>}
          </div>
        </div>

        {/* The opening words of their newest review. Clicking them opens the whole review. */}
        {latest && (
          <Link
            href={`/reviews/${latest.review.id}` as Route}
            className="mt-3.5 block max-w-[56ch] border-l-2 border-(--accent) pl-3 text-soft transition-colors duration-150 ease-out hover:text-ink"
            // The line beside the words takes the film's own color.
            style={{ "--accent": latest.film.accent } as CSSProperties}
          >
            {/* Read out before the words, which are also part of the link's name, so voice control can use what is on screen. */}
            <span className="sr-only">Read what {person.name} wrote: </span>
            {/* Review text is always rendered as text, never as HTML. One that is marked as a spoiler shows a short line instead. */}
            <span className="line-clamp-2 font-read text-[17px] leading-normal [overflow-wrap:anywhere]">{openingWords(latest.review)}</span>
            <span className="mt-1 block text-sm">On {latest.film.title}</span>
          </Link>
        )}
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
            <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="68px" href={`/films/${film.id}` as Route} />
            <p className="mt-1.5 text-[13px] leading-none">
              <Stars rating={review.rating} />
            </p>
          </li>
        ))}
      </ul>

      <FollowButton name={person.name} following={following} onChange={onFollow} />
    </li>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { Button } from "@/components/button";
import { FollowControl, FollowProblem } from "@/components/follows";
import { SectionHead } from "@/components/profile-parts";
import { ask, refusal } from "@/lib/api/ask";
import { everyoneAnswerSchema, personAddress, type FoundPerson } from "@/lib/people/shown";

type EveryoneListProps = {
  /** The first page of people, as the server read them for this reader, and whether there are more. */
  start: { people: FoundPerson[]; more: boolean };
  /** The list's name, for a screen reader: the heading it sits under says it for everyone else. */
  label: string;
  /** True where the rest can be asked for with "Show more". Left out where the list is only the newest few. */
  pages?: boolean;
};

const NOT_LOADED = "More didn’t load. Try again.";

/**
 * People on Halation, the newest account first (#367): each with their name and @username, which open their
 * page, and a Follow button. The rows are the ones the search for a person draws (components/people-search.tsx).
 * With `pages`, "Show more" asks for the next page (GET /api/v1/people/everyone).
 *
 * Only what the server sent is drawn, and who it sends is decided there (lib/people/everyone.ts). Nobody is
 * ranked and nothing is counted.
 */
export function EveryoneList({ start, label, pages = false }: EveryoneListProps) {
  const [people, setPeople] = useState(start.people);
  // The pages read so far, and whether there is one after them.
  const [read, setRead] = useState(1);
  const [more, setMore] = useState(start.more);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function showMore() {
    setLoading(true);
    setProblem(null);
    const answer = await ask("GET", `/api/v1/people/everyone?page=${read + 1}`);
    setLoading(false);
    const page = answer.answered && answer.ok ? everyoneAnswerSchema.safeParse(answer.body) : null;
    if (!page?.success) return setProblem((answer.answered && refusal(answer.body)) || NOT_LOADED);
    // Someone who joined since moves everyone one place down, so a person already shown is not shown twice.
    setPeople((shown) => [...shown, ...page.data.people.filter((one) => !shown.some((other) => other.username === one.username))]);
    setRead(read + 1);
    setMore(page.data.more);
  }

  return (
    <>
      <ul aria-label={label} className="border-t border-line">
        {people.map((person) => (
          <li key={person.username} className="border-b border-line py-2.5">
            <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3">
              <Avatar name={person.displayName} picture={pictureAddress(person.username, person.picture)} />
              <Link href={personAddress(person.username)} className="group grid min-w-0 justify-self-start rounded-xs leading-snug">
                <span className="truncate font-semibold group-hover:underline">{person.displayName}</span>
                <span className="truncate text-sm text-soft">@{person.username}</span>
              </Link>
              <FollowControl person={person} following={person.following} className="w-[108px] px-0" />
            </div>
            <FollowProblem username={person.username} className="mt-1.5" />
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-soft">
          {problem}
        </p>
      )}
      {pages && more && (
        <div className="mt-4">
          <Button variant="quiet" disabled={loading} onClick={() => void showMore()}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * "Everyone on Halation", in place of "Lately" on the People page: every person the reader may be shown, a page
 * at a time. With nobody else on the site it is one line.
 */
export function EveryoneOnHalation({ start }: { start: EveryoneListProps["start"] }) {
  return (
    <section aria-labelledby="everyone">
      <SectionHead id="everyone" title="Everyone on Halation" />
      {start.people.length > 0 ? <EveryoneList start={start} label="Everyone on Halation" pages /> : <p className="text-soft">Nobody else is here yet.</p>}
    </section>
  );
}

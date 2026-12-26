"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { FollowButton } from "@/components/follow-button";
import { sendFollow } from "@/lib/people/account";
import type { PersonNamed } from "@/lib/people/shown";

/** A follow or an unfollow pressed since the page was drawn. */
type Change = { on: boolean; displayName: string; picture?: string };

type Follows = {
  /** Every press since the page was drawn, by username. The newest press of a person is the one kept. */
  changed: Record<string, Change>;
  /** Why the last press was not saved, and whose button it was. */
  problem: { username: string; reason: string } | null;
  change: (person: PersonNamed, on: boolean) => void;
};

const FollowsContext = createContext<Follows | null>(null);

type FollowsProviderProps = {
  /**
   * The signed-in person's id, as the server gave it. It goes back with every follow (see SIGNED_IN_AS_HEADER).
   * Left out on a copy of the site with no database, where a follow is kept only in the page.
   */
  account?: string;
  children: ReactNode;
};

/**
 * Keeps every Follow button on a page in step: the search results, the people reached through a film, and the
 * names beside "Lately" all read the same presses. A press shows at once and is saved through the follow routes.
 * When the server refuses, the button goes back and the line under it says why. Unfollowing is one press and asks
 * nothing, and pressing again follows again. Nobody is told either way.
 */
export function FollowsProvider({ account, children }: FollowsProviderProps) {
  const [changed, setChanged] = useState<Follows["changed"]>({});
  const [problem, setProblem] = useState<Follows["problem"]>(null);

  function change(person: PersonNamed, on: boolean) {
    const press = (to: boolean) => setChanged((all) => ({ ...all, [person.username]: { on: to, displayName: person.displayName, picture: person.picture } }));
    setProblem(null);
    press(on);
    if (account === undefined) return;

    void sendFollow(account, person.username, on).then((sent) => {
      if (sent.ok) return;
      // Not saved, so the button goes back to how it was, and the line says why.
      press(!on);
      setProblem({ username: person.username, reason: sent.reason });
    });
  }

  return <FollowsContext value={{ changed, problem, change }}>{children}</FollowsContext>;
}

function useFollows(): Follows {
  const follows = useContext(FollowsContext);
  if (!follows) throw new Error("A Follow button needs a FollowsProvider around it.");
  return follows;
}

/** The presses since the page was drawn, for a list of people that has to follow them. */
export function useFollowChanges(): Follows["changed"] {
  return useFollows().changed;
}

type FollowControlProps = {
  person: PersonNamed;
  /** True when the reader followed them as the page was drawn. */
  following: boolean;
  /** The button's width. See FollowButton. */
  className?: string;
};

/** The Follow button for one person, among the others on the page. */
export function FollowControl({ person, following, className }: FollowControlProps) {
  const { changed, change } = useFollows();
  return <FollowButton name={person.username} following={changed[person.username]?.on ?? following} onChange={(on) => change(person, on)} className={className} />;
}

/** The line that says why a press on this person's button was not saved. Nothing when it was. */
export function FollowProblem({ username, className = "" }: { username: string; className?: string }) {
  const { problem } = useFollows();
  if (problem?.username !== username) return null;
  return (
    <p role="alert" className={`text-sm text-soft ${className}`}>
      {problem.reason}
    </p>
  );
}

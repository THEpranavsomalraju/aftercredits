"use client";

import { useState } from "react";
import { FollowButton } from "@/components/follow-button";
import { MoreMenu } from "@/components/more-menu";
import { sendFollow } from "@/lib/people/account";
import { personAddress } from "@/lib/people/shown";

type PersonActionsProps = {
  /** The signed-in person's id, as the server gave it. It goes back with every follow (see SIGNED_IN_AS_HEADER). */
  account: string;
  /** The person this profile is of. */
  username: string;
  /** True when the reader follows them as the page opens. */
  following: boolean;
};

/**
 * What a reader can do on someone else's profile: follow them, and the menu of things done rarely, which for
 * now has "Copy link" alone.
 *
 * A follow is saved through the follow routes. The button changes at once, and changes back with the reason when
 * the server refuses. Unfollowing is one press and asks nothing. Nobody is told either way, and no count is shown.
 */
export function PersonActions({ account, username, following: startsFollowing }: PersonActionsProps) {
  const [following, setFollowing] = useState(startsFollowing);
  // Why the last follow was not saved.
  const [problem, setProblem] = useState<string | null>(null);
  // What the menu just did, said under the buttons and read out.
  const [said, setSaid] = useState("");

  function follow(on: boolean) {
    setProblem(null);
    setSaid("");
    setFollowing(on);
    void sendFollow(account, username, on).then((sent) => {
      if (sent.ok) return;
      // Not saved, so the button goes back to how it was, and the line says why.
      setFollowing(!on);
      setProblem(sent.reason);
    });
  }

  async function copyLink() {
    setProblem(null);
    try {
      await navigator.clipboard.writeText(new URL(personAddress(username), window.location.origin).href);
      setSaid("Link copied");
    } catch {
      setSaid("The link didn’t copy. Try again.");
    }
  }

  return (
    <div className="mt-4">
      <div className="flex items-center gap-2">
        <FollowButton name={username} following={following} onChange={follow} main className="min-w-[118px] lg:flex-1" />
        {/* Block and Report join "Copy link" here (#297). */}
        <MoreMenu label="More" items={[{ label: "Copy link", onSelect: () => void copyLink() }]} onOpen={() => setSaid("")} />
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-soft">
          {problem}
        </p>
      )}
      <p role="status" className="mt-2 text-sm text-soft empty:hidden">
        {said}
      </p>
    </div>
  );
}

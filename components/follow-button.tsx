"use client";

import { useState } from "react";
import { Button } from "@/components/button";

type FollowButtonProps = {
  /** The username of the person to follow. */
  name: string;
  /** True when the viewer already follows them. */
  following: boolean;
};

/**
 * Follow or unfollow a person.
 *
 * For now the choice is kept only in the page and is gone on reload: nothing
 * is saved. The Follow API (#31) replaces the inside of this component.
 */
export function FollowButton({ name, following: startsFollowing }: FollowButtonProps) {
  const [following, setFollowing] = useState(startsFollowing);

  return (
    <Button
      variant={following ? "outlined" : "quiet"}
      aria-pressed={following}
      onClick={() => setFollowing(!following)}
      // One width for both words, so the row does not shift when the label changes.
      className="w-[118px]"
    >
      {following ? "Following" : "Follow"}
      {/* The name is read out but not shown, so a list of these buttons can be told apart by ear. */}
      <span className="sr-only">&nbsp;{name}</span>
    </Button>
  );
}

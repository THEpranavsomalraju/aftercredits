"use client";

import { Button } from "@/components/button";

type FollowButtonProps = {
  /** The username of the person to follow. */
  name: string;
  /** True when the viewer follows them. */
  following: boolean;
  onChange: (following: boolean) => void;
};

/** Follow or unfollow a person. Whoever draws it keeps the choice (see components/people-sections.tsx). */
export function FollowButton({ name, following, onChange }: FollowButtonProps) {
  return (
    <Button
      variant={following ? "outlined" : "quiet"}
      aria-pressed={following}
      onClick={() => onChange(!following)}
      // Found again by this after the person moves to the other list, so the keyboard stays on it.
      data-follow={name}
      // One width for both words, so the row does not shift when the label changes.
      className="w-[118px]"
    >
      {following ? "Following" : "Follow"}
      {/* The name is read out but not shown, so a list of these buttons can be told apart by ear. */}
      <span className="sr-only">&nbsp;{name}</span>
    </Button>
  );
}

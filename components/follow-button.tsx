"use client";

import { Button } from "@/components/button";

type FollowButtonProps = {
  /** The username of the person to follow. */
  name: string;
  /** True when the viewer follows them. */
  following: boolean;
  onChange: (following: boolean) => void;
  /** True where following is the main thing to do, as on a person's profile: "Follow" is then the white button. */
  main?: boolean;
  /** The button's width. One width for both words when left out. */
  className?: string;
};

/** Follow or unfollow a person. Whoever draws it keeps the choice (see components/people-sections.tsx). */
export function FollowButton({ name, following, onChange, main = false, className = "w-[118px]" }: FollowButtonProps) {
  return (
    <Button
      variant={following ? "outlined" : main ? "white" : "quiet"}
      aria-pressed={following}
      onClick={() => onChange(!following)}
      // Found again by this after the person moves to the other list, so the keyboard stays on it.
      data-follow={name}
      // One width for both words, so the row does not shift when the label changes.
      className={className}
    >
      {following ? "Following" : "Follow"}
      {/* The name is read out but not shown, so a list of these buttons can be told apart by ear. */}
      <span className="sr-only">&nbsp;{name}</span>
    </Button>
  );
}

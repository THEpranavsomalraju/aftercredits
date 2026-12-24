"use client";

import { catchError } from "next/error";

type CardDidNotDrawProps = {
  onTryAgain: () => void;
  /** Where the line stands: in the middle of the dark window the card opens in, or among the profile's own lines. */
  place: "window" | "profile";
  className?: string;
};

const tryAgainClass =
  "tap-room cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** The one line that stands where a "You on film" card would be when it could not be drawn (#285). */
export function CardDidNotDraw({ onTryAgain, place, className = "" }: CardDidNotDrawProps) {
  return (
    <div className={`${place === "window" ? "flex flex-col items-center gap-2 py-16 text-center" : "flex flex-wrap items-baseline gap-x-3 gap-y-1"} ${className}`}>
      <p role="status" className={place === "window" ? "text-soft" : "text-sm text-soft"}>
        The card didn’t draw.
      </p>
      <button type="button" onClick={onTryAgain} className={tryAgainClass}>
        Try again
      </button>
    </div>
  );
}

/**
 * Around the whole of "Me on film" on a profile: the button, its window and the card, and the reading of the
 * card on the server. Whatever of it fails, the line stands where the button would be and the rest of the profile
 * shows. "Try again" asks the server again and starts the part afresh
 * (node_modules/next/dist/docs/app/api-reference/functions/catchError.md).
 */
export const CardOrLine = catchError(function CardLine({ className }: { className?: string }, { retry }) {
  return <CardDidNotDraw place="profile" className={className} onTryAgain={retry} />;
});

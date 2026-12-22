import type { CSSProperties } from "react";
import { RATING_MAX } from "@/lib/config";
import { ratingValues, starFillPercent } from "@/lib/ratings";

// The .stars class in app/globals.css reads these two values.
function starStyle(rating: number): CSSProperties {
  return { "--stars": RATING_MAX, "--fill": `${starFillPercent(rating)}%` } as CSSProperties;
}

/** Shows a rating as a row of stars. Its size follows the text size around it. */
export function Stars({ rating }: { rating: number }) {
  return (
    <span
      role="img"
      aria-label={`${rating} out of ${RATING_MAX}`}
      className="stars align-[-2px]"
      style={starStyle(rating)}
    />
  );
}

type StarRatingInputProps = {
  /** The form field name. */
  name: string;
  /** The chosen rating, or null before the person has picked one. */
  value: number | null;
  onChange: (rating: number) => void;
  label?: string;
};

/**
 * Lets a person pick a rating in half stars.
 *
 * It is a row of invisible radio buttons, one per half star, with the star
 * picture drawn on top. Radio buttons give us keyboard use for free: Tab moves
 * in, and the arrow keys change the rating.
 */
export function StarRatingInput({ name, value, onChange, label = "Your rating" }: StarRatingInputProps) {
  const values = ratingValues();

  return (
    <fieldset
      aria-label={label}
      className="relative flex h-11 w-[200px] rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent"
    >
      {values.map((rating) => (
        <input
          key={rating}
          type="radio"
          name={name}
          value={rating}
          checked={value === rating}
          onChange={() => onChange(rating)}
          aria-label={`${rating} ${rating === 1 ? "star" : "stars"}`}
          className="h-11 cursor-pointer appearance-none opacity-0"
          style={{ width: `${100 / values.length}%` }}
        />
      ))}
      <span
        aria-hidden="true"
        className="stars pointer-events-none absolute top-0.5 left-0 text-[40px]"
        style={starStyle(value ?? 0)}
      />
    </fieldset>
  );
}

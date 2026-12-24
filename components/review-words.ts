// How a review is set where it is shown away from its film page (components/review-preview.tsx), shared with the
// words read in place (components/review-in-place.tsx).

/** How a review's words are set in a preview. Whoever draws them says how many lines. */
export const words = "mt-1.5 mb-1.5 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]";

/** "Read review", as a link or as a button. */
export const readReview =
  "flex min-h-11 cursor-pointer items-center underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

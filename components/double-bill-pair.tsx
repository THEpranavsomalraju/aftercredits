import { Poster } from "@/components/poster";
import type { FilmToSave } from "@/lib/saved/model";

type BillPairProps = {
  first: FilmToSave;
  second: FilmToSave;
  /** Tells the browser how wide one poster is drawn, so it picks the right image size. */
  sizes?: string;
};

/**
 * The two posters of a double bill as one object: side by side in one frame,
 * touching, with a hairline of the page between them. Its width comes from
 * whatever it is placed in. Something beside it must name the films.
 */
export function BillPair({ first, second, sizes = "140px" }: BillPairProps) {
  return (
    // Only the outer corners are round, so the two read as one sheet cut down the middle.
    <span
      aria-hidden="true"
      className="grid grid-cols-2 gap-0.5 overflow-hidden rounded-poster *:rounded-none *:after:rounded-none"
    >
      <Poster title={first.title} src={first.poster} color={first.accent} sizes={sizes} decorative />
      <Poster title={second.title} src={second.poster} color={second.accent} sizes={sizes} decorative />
    </span>
  );
}

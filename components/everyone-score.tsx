import { EVERYONE_MIN_RATINGS } from "@/lib/config";
import type { Film } from "@/lib/films/types";
import { CoveredScore } from "@/components/hide-scores";
import { formatCount, formatScore } from "@/lib/format";

/**
 * The Everyone score, always in gray with a thin line in the film's color under the number, always with the number of ratings behind it
 * so people can judge how much to trust it. Films with too few ratings say so.
 * It stays covered for a person who chose "Hide scores until I ask".
 */
export function EveryoneScore({ film, withCount = false }: { film: Film; withCount?: boolean }) {
  if (film.ratingCount < EVERYONE_MIN_RATINGS) {
    return <span className="text-soft">Not enough reviews yet</span>;
  }
  return (
    <span className="text-everyone tabular-nums">
      <CoveredScore filmTitle={film.title}>
        <span className="text-soft">Everyone</span>&nbsp;
        {/* The number stays gray. Only the thin line under it takes the film's own color. */}
        <span
          className="font-semibold underline decoration-2 underline-offset-[5px]"
          style={{ textDecorationColor: film.accent }}
        >
          {formatScore(film.everyoneScore)}
        </span>
        {withCount && <span className="text-soft"> from {formatCount(film.ratingCount)}&nbsp;ratings</span>}
      </CoveredScore>
    </span>
  );
}

import { EVERYONE_MIN_RATINGS } from "@/lib/config";
import type { Film } from "@/lib/films/types";
import { CoveredScore } from "@/components/hide-scores";
import { formatCount, formatScore } from "@/lib/format";

/**
 * The Everyone score, always in gray, always with the number of ratings behind it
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
        Everyone&nbsp;{formatScore(film.everyoneScore)}
        {withCount && <span className="text-soft"> from {formatCount(film.ratingCount)}&nbsp;ratings</span>}
      </CoveredScore>
    </span>
  );
}

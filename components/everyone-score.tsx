import type { Film } from "@/lib/films/types";
import { CoveredScore } from "@/components/hide-scores";
import { everyonePlace } from "@/lib/scores/everyone";

/**
 * The Everyone score, always in gray with a thin line in the film's color under the number, always with the number of ratings behind it
 * so people can judge how much to trust it. A film with too few ratings here shows TMDB's average and says it is TMDB's,
 * and a film with neither says so (see everyonePlace).
 * It stays covered for a person who chose "Hide scores until I ask".
 */
export function EveryoneScore({ film, withCount = false }: { film: Film; withCount?: boolean }) {
  const place = everyonePlace(film);
  if (place.kind === "none") {
    return <span className="text-soft">{place.words}</span>;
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
          {place.score}
        </span>
        {/* Whose number it is goes with it always. Only the count of ratings made here is left to the caller. */}
        {place.kind === "tmdb" && <span className="text-soft">, {place.shortSource}</span>}
        {place.kind === "everyone" && withCount && <span className="text-soft"> from {place.ratings}&nbsp;ratings</span>}
      </CoveredScore>
    </span>
  );
}

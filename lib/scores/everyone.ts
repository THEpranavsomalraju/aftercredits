import { toOneDecimal, usualRatingOf } from "@/lib/calls/guess";
import type { Film } from "@/lib/films/types";
import { formatCount, formatScore } from "@/lib/format";

/**
 * What stands in the Everyone place on a film page. A film with too few ratings here starts from TMDB's average:
 * it stands as the Everyone score, and the line under it says whose number it is. At the minimum number of ratings
 * the place switches to the score worked out from the ratings made here, with how many they are. That score starts
 * at TMDB's average and each rating moves it (lib/scores/measures.ts), so the switch is a small step and not a jump.
 * Under the minimum the number shown is TMDB's alone, as the line says.
 */
export type EveryonePlace =
  /** The film has enough ratings here. `ratings` is how many the score is built from. */
  | { kind: "everyone"; score: string; ratings: string }
  /** Too few ratings here, and enough votes on TMDB. `score` is TMDB's average in stars, and `source` says so. */
  | { kind: "tmdb"; score: string; source: string; shortSource: string }
  /** Too few of both. */
  | { kind: "none"; words: string };

/** Whose number it is, for a single line of small text where the score is one of several things said about a film. */
export const TMDB_SHORT_SOURCE = "TMDB’s average";

/**
 * Which of the three a film gets. It asks usualRatingOf, the same as the Your taste score beside it,
 * so the number here and the one in the line under Your taste are always the same number from the same place.
 */
export function everyonePlace(film: Pick<Film, "everyoneScore" | "ratingCount" | "tmdbRating">): EveryonePlace {
  const usual = usualRatingOf(film);
  if (!usual) return { kind: "none", words: "Not enough ratings yet" };
  if (usual.from === "everyone") {
    return { kind: "everyone", score: formatScore(usual.value), ratings: formatCount(film.ratingCount) };
  }
  return {
    kind: "tmdb",
    // Rounded the way the guess rounds it, so "TMDB’s average is 4.3 stars" under Your taste says the same.
    score: formatScore(toOneDecimal(usual.value)),
    source: "TMDB’s average, until enough people rate it here",
    shortSource: TMDB_SHORT_SOURCE,
  };
}

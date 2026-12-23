import { z } from "zod";
import { STILL_FALLBACK_MIN_WIDTH, STILL_MIN_WIDTH, STILL_PRIOR_AVERAGE, STILL_PRIOR_VOTES } from "@/lib/config";

// Choosing the still for the top of a film page from the pictures TMDB has for the film.
// No fetching here, so it can be tested with made-up answers.

/** One wide picture as TMDB lists it. "iso_639_1" is the language of the words on it, and null when it has none. */
const backdropSchema = z.object({
  file_path: z.string().startsWith("/"),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  iso_639_1: z.string().nullable(),
  vote_average: z.number().min(0),
  vote_count: z.number().int().min(0),
});

// A picture we cannot read is left out. It does not spoil the rest of the list.
const imagesSchema = z.object({ backdrops: z.array(backdropSchema.nullable().catch(null)) });

/** A still: where it is on TMDB's image server, and its size in pixels. */
export type TmdbStill = { path: string; width: number; height: number };

/** The address that asks TMDB for a film's pictures with no words on them. */
export function stillsPath(tmdbId: number): string {
  return `/movie/${tmdbId}/images?include_image_language=null`;
}

/**
 * The still to show for a film, or null when TMDB has none that will do.
 *
 * Only pictures TMDB lists as having no words on them count, so a title card is never chosen.
 * A hand-picked still wins when TMDB still has it. Otherwise it is the best voted of those at least
 * STILL_MIN_WIDTH wide, and the wider of two voted the same. When none is that wide it is the film's default
 * picture, if that one has no words and is at least STILL_FALLBACK_MIN_WIDTH wide.
 *
 * TMDB cannot tell a frame of the film from a poster-like collage: both count as pictures with no words.
 */
export function pickStill(answer: unknown, defaultPath: string | null, handPicked?: string): TmdbStill | null {
  const textless = imagesSchema
    .parse(answer)
    .backdrops.filter((picture) => picture !== null)
    .filter((picture) => picture.iso_639_1 === null);

  const wide = textless.filter((picture) => picture.width >= STILL_MIN_WIDTH);
  const best = [...wide].sort((a, b) => weighedVote(b) - weighedVote(a) || b.width - a.width)[0];
  const chosen =
    textless.find((picture) => picture.file_path === handPicked) ??
    best ??
    textless.find((picture) => picture.file_path === defaultPath && picture.width >= STILL_FALLBACK_MIN_WIDTH);

  return chosen ? { path: chosen.file_path, width: chosen.width, height: chosen.height } : null;
}

/** A picture's average vote, pulled toward STILL_PRIOR_AVERAGE the fewer votes it has. */
function weighedVote(picture: { vote_average: number; vote_count: number }): number {
  const votes = picture.vote_count + STILL_PRIOR_VOTES;
  return (picture.vote_average * picture.vote_count + STILL_PRIOR_AVERAGE * STILL_PRIOR_VOTES) / votes;
}

"use server";

import { z } from "zod";
import { whoIsAsking } from "@/lib/auth/session";
import { GUESS_RATINGS_READ } from "@/lib/config";
import { overLimit } from "@/lib/limits";
import { usualRatingsOf, type FoundUsual } from "./usual";

const filmsSchema = z
  .array(z.object({ filmId: z.string().min(1).max(64), tmdbId: z.number().int().positive().optional() }))
  .max(GUESS_RATINGS_READ);

/**
 * What the films a person has rated usually get, so their browser can work out how tough a
 * grader they are. The ratings themselves never leave the browser: only which films they are.
 * Null when the person is signed out, the films cannot be read, or they asked about too many films in a short time.
 */
export async function findUsualRatings(input: unknown): Promise<FoundUsual[] | null> {
  const asker = await whoIsAsking();
  if (!asker.signedIn) return null;

  const films = filmsSchema.safeParse(input);
  if (!films.success) return null;

  // Counted in films, because each one may be a question to TMDB.
  if ((await overLimit("usual-ratings", asker.id, { cost: films.data.length })) !== null) return null;

  return usualRatingsOf(films.data);
}

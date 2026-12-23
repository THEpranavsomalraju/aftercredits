"use server";

import { z } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import { GUESS_RATINGS_READ } from "@/lib/config";
import { usualRatingsOf, type FoundUsual } from "./usual";

const filmsSchema = z
  .array(z.object({ filmId: z.string().min(1).max(64), tmdbId: z.number().int().positive().optional() }))
  .max(GUESS_RATINGS_READ);

/**
 * What the films a person has rated usually get, so their browser can work out how tough a
 * grader they are. The ratings themselves never leave the browser: only which films they are.
 * Null when the person is signed out or the films cannot be read.
 */
export async function findUsualRatings(input: unknown): Promise<FoundUsual[] | null> {
  if (!(await isSignedIn())) return null;

  const films = filmsSchema.safeParse(input);
  if (!films.success) return null;

  return usualRatingsOf(films.data);
}

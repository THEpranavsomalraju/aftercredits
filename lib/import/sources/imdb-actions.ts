"use server";

import { z } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import { IMPORT_MATCH_CHUNK_SIZE, IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import type { MatchChunkResult } from "@/lib/import/actions";
import { findMatch, toMatchedFilm, type MatchOutcome } from "@/lib/import/match";
import { searchTmdb } from "@/lib/import/tmdb";
import { tmdbToken } from "@/lib/tmdb/client";
import { findByImdbId } from "./imdb-tmdb";

// The same shape as IMDB_ID in ./imdb.ts. It is written again here because that file is read in the browser.
const filmSchema = z.object({
  imdbId: z.string().regex(/^tt\d{7,10}$/),
  title: z.string().trim().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().min(1000).max(9999).nullable(),
});

const chunkSchema = z.array(filmSchema).min(1).max(IMPORT_MATCH_CHUNK_SIZE);

/** One film: by its IMDb id first, and by title and year when TMDB has no film under that id. */
async function matchOne(film: z.infer<typeof filmSchema>): Promise<MatchOutcome> {
  const found = await findByImdbId(film.imdbId);
  if (found.status === "failed") return { status: "failed" };
  if (found.status === "found") return { status: "matched", film: toMatchedFilm(found.film) };
  return findMatch(film, searchTmdb);
}

/**
 * Matches a few films from an IMDb ratings file to TMDB. The same rules as matchImportedFilms
 * in lib/import/actions.ts: signed in, checked, a few at a time, and the same answers.
 */
export async function matchImdbFilms(input: unknown): Promise<MatchChunkResult> {
  if (!(await isSignedIn())) return { ok: false, reason: "signed-out", message: "Sign in again to match your films." };

  const films = chunkSchema.safeParse(input);
  if (!films.success) return { ok: false, reason: "invalid", message: "Those films could not be read. Choose the file again." };

  if (tmdbToken() === "") {
    return { ok: false, reason: "unavailable", message: "Matching films is not available right now, so nothing can be kept yet." };
  }

  const outcomes = await Promise.all(films.data.map(matchOne));
  // One lookup that failed says nothing about the film, so the whole group is asked again.
  if (outcomes.some((outcome) => outcome.status === "failed")) {
    return { ok: false, reason: "failed", message: "We could not reach the film database. Try again in a moment." };
  }

  return { ok: true, matches: outcomes.map((outcome) => (outcome.status === "matched" ? outcome.film : null)) };
}

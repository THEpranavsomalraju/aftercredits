"use server";

import { z } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import { IMPORT_FIX_RESULTS, IMPORT_MATCH_CHUNK_SIZE, IMPORT_TITLE_MAX_CHARS, SEARCH_MAX_CHARS } from "@/lib/config";
import { tmdbToken } from "@/lib/tmdb/client";
import { findMatch, toMatchedFilm, type MatchedFilm } from "./match";
import { searchTmdb } from "./tmdb";

const filmSchema = z.object({
  title: z.string().trim().min(1).max(IMPORT_TITLE_MAX_CHARS),
  // A four-digit year, the same rule the export parser uses.
  year: z.number().int().min(1000).max(9999).nullable(),
});

const chunkSchema = z.array(filmSchema).min(1).max(IMPORT_MATCH_CHUNK_SIZE);

const searchSchema = z.string().trim().min(1).max(SEARCH_MAX_CHARS);

/** Why a request did nothing. Only "failed" is worth trying again as it is. */
export type ImportRefusal = {
  ok: false;
  reason: "signed-out" | "invalid" | "unavailable" | "failed";
  /** Safe to show. */
  message: string;
};

const SIGNED_OUT: ImportRefusal = { ok: false, reason: "signed-out", message: "Sign in again to match your films." };
const UNAVAILABLE: ImportRefusal = {
  ok: false,
  reason: "unavailable",
  message: "Matching films is not available right now, so nothing can be kept yet.",
};
const FAILED: ImportRefusal = {
  ok: false,
  reason: "failed",
  message: "We could not reach the film database. Try again in a moment.",
};

export type MatchChunkResult =
  /** One answer per film sent, in the same order. Null is a film TMDB does not have under that title and year. */
  { ok: true; matches: (MatchedFilm | null)[] } | ImportRefusal;

/**
 * Matches a few films from an export to TMDB by title and year. The browser calls this
 * once per small group, one group after another, so only a few searches run at a time.
 */
export async function matchImportedFilms(input: unknown): Promise<MatchChunkResult> {
  if (!(await isSignedIn())) return SIGNED_OUT;

  const films = chunkSchema.safeParse(input);
  if (!films.success) return { ok: false, reason: "invalid", message: "Those films could not be read. Choose the file again." };

  if (tmdbToken() === "") return UNAVAILABLE;

  const outcomes = await Promise.all(films.data.map((film) => findMatch(film, searchTmdb)));
  // One search that failed says nothing about the film, so the whole group is asked again. What did answer is already kept.
  if (outcomes.some((outcome) => outcome.status === "failed")) return FAILED;

  return { ok: true, matches: outcomes.map((outcome) => (outcome.status === "matched" ? outcome.film : null)) };
}

export type FixSearchResult = { ok: true; films: MatchedFilm[] } | ImportRefusal;

/** Films to offer for an unmatched film, for what the person has typed. */
export async function searchFilmsToFix(input: unknown): Promise<FixSearchResult> {
  if (!(await isSignedIn())) return { ...SIGNED_OUT, message: "Sign in again to search." };

  const query = searchSchema.safeParse(input);
  if (!query.success) return { ok: false, reason: "invalid", message: "Type a title to search for." };

  if (tmdbToken() === "") return { ...UNAVAILABLE, message: "Search is not available right now." };

  const candidates = await searchTmdb(query.data, null);
  if (candidates === null) return FAILED;

  return { ok: true, films: candidates.slice(0, IMPORT_FIX_RESULTS).map(toMatchedFilm) };
}

"use server";

import { z } from "zod";
import { tooManyLine } from "@/lib/api/answers";
import { whoIsAsking } from "@/lib/auth/session";
import { IMPORT_FIX_RESULTS, IMPORT_MATCH_CHUNK_SIZE, SEARCH_MAX_CHARS } from "@/lib/config";
import { filmQuerySchema } from "@/lib/films/query";
import { findFilms } from "@/lib/films/search";
import { overLimit } from "@/lib/limits";
import { tmdbToken } from "@/lib/tmdb/client";
import { filmToMatchSchema } from "./film-schema";
import { findMatch, type MatchedFilm } from "./match";
import { searchTmdb } from "./tmdb";

const chunkSchema = z.array(filmToMatchSchema).min(1).max(IMPORT_MATCH_CHUNK_SIZE);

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
  message: "Films can’t be matched right now. Try again later.",
};
const FAILED: ImportRefusal = {
  ok: false,
  reason: "failed",
  message: "The film database didn’t answer. Try again.",
};

/**
 * The refusal for a person who is over a rate limit (lib/limits). It is "failed", the one reason worth trying
 * again, so the screen keeps what it has and offers to go on. The line says when.
 */
const tooMany = (waitSeconds: number): ImportRefusal => ({ ...FAILED, message: tooManyLine(waitSeconds) });

export type MatchChunkResult =
  /** One answer per film sent, in the same order. Null is a film TMDB does not have under that title and year. */
  { ok: true; matches: (MatchedFilm | null)[] } | ImportRefusal;

/**
 * Matches a few films from an export to TMDB by title and year. The browser calls this
 * once per small group, one group after another, so only a few searches run at a time.
 */
export async function matchImportedFilms(input: unknown): Promise<MatchChunkResult> {
  const asker = await whoIsAsking();
  if (!asker.signedIn) return SIGNED_OUT;

  const films = chunkSchema.safeParse(input);
  if (!films.success) return { ok: false, reason: "invalid", message: "Those films couldn’t be read. Choose the file again." };

  if (tmdbToken() === "") return UNAVAILABLE;

  // Counted in films, because each one is a search of TMDB.
  const wait = await overLimit("import-match", asker.id, { cost: films.data.length });
  if (wait !== null) return tooMany(wait);

  const outcomes = await Promise.all(films.data.map((film) => findMatch(film, searchTmdb)));
  // One search that failed says nothing about the film, so the whole group is asked again. What did answer is already kept.
  if (outcomes.some((outcome) => outcome.status === "failed")) return FAILED;

  return { ok: true, matches: outcomes.map((outcome) => (outcome.status === "matched" ? outcome.film : null)) };
}

export type FixSearchResult = { ok: true; films: MatchedFilm[] } | ImportRefusal;

/** Films to offer for an unmatched film, for what the person has typed. */
export async function searchFilmsToFix(input: unknown): Promise<FixSearchResult> {
  const asker = await whoIsAsking();
  if (!asker.signedIn) return { ...SIGNED_OUT, message: "Sign in again to search." };

  const query = searchSchema.safeParse(input);
  if (!query.success) return { ok: false, reason: "invalid", message: "Type a title." };

  if (tmdbToken() === "") return { ...UNAVAILABLE, message: "Search isn’t available right now." };

  // The same search as GET /api/v1/films, so the same limit.
  const wait = await overLimit("search", asker.id);
  if (wait !== null) return tooMany(wait);

  // The same search as the Films page and the log window, so a director's name finds their films here too.
  const found = await findFilms(filmQuerySchema.parse({ q: query.data }), IMPORT_FIX_RESULTS);
  if (!found.ok) return FAILED;

  return {
    ok: true,
    // With a token every film found is TMDB's, so each has its TMDB id.
    films: found.films.flatMap((film) =>
      film.tmdbId === undefined ? [] : [{ tmdbId: film.tmdbId, title: film.title, year: film.year, ...(film.poster && { poster: film.poster }) }],
    ),
  };
}

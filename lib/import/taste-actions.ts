"use server";

import { z } from "zod";
import { TASTE_READ_LOOKUP_MAX } from "@/lib/config";
import { overLimit } from "@/lib/limits";
import { tmdbToken } from "@/lib/tmdb/client";
import { filmToMatchSchema } from "./film-schema";
import { findCandidate } from "./match";
import { toStarAverage, type FoundFilm } from "./taste";
import { searchTmdb } from "./tmdb";

const lookupSchema = z.array(filmToMatchSchema).min(1).max(TASTE_READ_LOOKUP_MAX);

export type TasteLookupResult =
  /** One answer per film sent, in the same order. Null is a film that was not found, or whose search failed. */
  | { ok: true; films: (FoundFilm | null)[] }
  /** "unavailable" means there is nothing to ask: this server has no TMDB token. */
  | { ok: false; reason: "invalid" | "unavailable" };

/**
 * Looks up the few films the taste read shows: a poster for each, and TMDB's public average.
 *
 * THIS IS THE ONE LOOKUP A PERSON WITHOUT AN ACCOUNT MAY MAKE, so there is no sign-in check,
 * on purpose. What stands in its place is the size of the request: at most TASTE_READ_LOOKUP_MAX
 * films, checked here whatever the page sent, and a limit on how many requests one network address
 * may make ("taste-read" in RATE_LIMITS). That count is kept under a hash of the address, never the address
 * (lib/limits/who.ts). It only reads from TMDB, keeps nothing else about the
 * person, and gives back nothing that is not public. Do not add anything here that needs an account.
 *
 * A search that fails gives null for that film and nothing more, so the page shows what it can.
 */
export async function lookUpReadFilms(input: unknown): Promise<TasteLookupResult> {
  const films = lookupSchema.safeParse(input);
  if (!films.success) return { ok: false, reason: "invalid" };

  if (tmdbToken() === "") return { ok: false, reason: "unavailable" };

  // Over the limit, the read is shown without its posters, as when TMDB cannot be asked. This is the one limit
  // that refuses when the database cannot keep count: anyone at all can ask here, and every answer costs TMDB searches.
  if ((await overLimit("taste-read", null, { whenDown: "refuse" })) !== null) return { ok: false, reason: "unavailable" };

  const outcomes = await Promise.all(films.data.map((film) => findCandidate(film, searchTmdb)));
  return {
    ok: true,
    films: outcomes.map((outcome) => {
      if (outcome.status !== "matched") return null;
      const { poster, voteAverage, voteCount } = outcome.candidate;
      return {
        ...(poster && { poster }),
        ...(voteAverage !== undefined && voteCount !== undefined && { average: toStarAverage(voteAverage), votes: voteCount }),
      };
    }),
  };
}

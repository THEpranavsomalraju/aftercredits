"use server";

import { z } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import { EVERYONE_MIN_RATINGS, LOG_PICK_COUNT, SEARCH_MAX_CHARS } from "@/lib/config";
import { isLiveSite } from "@/lib/env";
import { filmQuerySchema } from "@/lib/films/query";
import { getFilm, listFilms } from "@/lib/films/source";
import { countsTowardEveryone, logSchema, toPickedFilm, type PickedFilm } from "./log";

const searchSchema = z.string().trim().max(SEARCH_MAX_CHARS);

/** Films to offer in the log window for what the person has typed. No scores are sent. */
export async function findFilmsToLog(search: unknown): Promise<PickedFilm[]> {
  const q = searchSchema.safeParse(search);
  if (!q.success || !(await isSignedIn())) return [];

  const { films } = await listFilms(filmQuerySchema.parse({ q: q.data, sort: "title" }));
  return films.slice(0, LOG_PICK_COUNT).map(toPickedFilm);
}

export type SaveLogResult =
  | {
      ok: true;
      /**
       * The Everyone score, shown only now that the person has rated.
       * Null when the film has too few ratings, or when they saved without a rating.
       */
      everyoneScore: number | null;
      ratingCount: number;
      /** True when the rating counts toward the Everyone score. See countsTowardEveryone. */
      counted: boolean;
    }
  | { ok: false; message: string };

/** Saves a person's log of one film: a rating, unless they did not finish it, and what they wrote. */
export async function saveLog(input: unknown): Promise<SaveLogResult> {
  if (!(await isSignedIn())) return { ok: false, message: "Sign in again to save this." };

  const parsed = logSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  const film = await getFilm(parsed.data.filmId);
  if (!film) return { ok: false, message: "We could not find that film. Pick it again." };

  // There is no database yet, so nothing is stored. The Log API (#21) saves
  // the log here. Until then the live site says so instead of pretending.
  if (isLiveSite()) return { ok: false, message: "Saving is not ready yet. Your draft is kept in this browser." };

  // Scores stay hidden until the person rates, so a log without a rating gets none back.
  const rated = parsed.data.rating !== undefined;

  return {
    ok: true,
    everyoneScore: rated && film.ratingCount >= EVERYONE_MIN_RATINGS ? film.everyoneScore : null,
    ratingCount: film.ratingCount,
    counted: countsTowardEveryone(parsed.data),
  };
}

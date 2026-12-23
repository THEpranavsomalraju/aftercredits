"use server";

import { isSignedIn } from "@/lib/auth/session";
import { toOneDecimal, usualRatingOf } from "@/lib/calls/guess";
import { isLiveSite } from "@/lib/env";
import { getFilm } from "@/lib/films/source";
import { countsTowardEveryone, logSchema } from "./log";
import { toCheckedLog, type CheckedLog } from "./mine";

export type CheckLogResult =
  | {
      ok: true;
      /**
       * The Everyone score, shown only now that the person has rated.
       * Null when the film has too few ratings, or when they saved without a rating.
       * It is the number the film's page shows: TMDB's average while too few people have rated the film here.
       */
      everyoneScore: number | null;
      /** True when that number is TMDB's average, so the window can say whose it is. */
      everyoneFromTmdb: boolean;
      ratingCount: number;
      /** True when the rating counts toward the Everyone score. See countsTowardEveryone. */
      counted: boolean;
      /**
       * False on the live site, where logs are kept in the person's browser and nothing reaches
       * a score yet. The window then says so, and does not claim the rating counts.
       */
      scored: boolean;
      /** The log as it was checked here. The browser keeps exactly this, and nothing it was not sent back. */
      log: CheckedLog;
      /** Who directed the film, or "" when nobody is credited. The log keeps it beside the title. */
      director: string;
    }
  | { ok: false; message: string };

/**
 * Checks a person's log of one film, for a copy of the site where the browser keeps the log: a rating, unless they
 * did not finish it, and what they wrote. Nothing is stored here. The server hands the checked log back, and the
 * browser keeps it (lib/logs/store.ts).
 *
 * Where logs are kept in the account this is not called: POST /api/v1/me/logs checks with the same rules and saves.
 *
 * The film is saved in our database, where there is one (getFilm).
 */
export async function checkLog(input: unknown): Promise<CheckLogResult> {
  if (!(await isSignedIn())) return { ok: false, message: "Sign in again to save this." };

  const parsed = logSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  // A failure is answered, not thrown, so what the person wrote stays in the window for another try.
  const film = await getFilm(parsed.data.filmId).catch(() => "unavailable" as const);
  if (film === "unavailable") return { ok: false, message: "That film didn’t load. Try again." };
  if (!film) return { ok: false, message: "That film wasn’t found. Pick it again." };

  // On the live site nothing reaches a score yet, so no score is shown and none is claimed.
  if (isLiveSite()) {
    return { ok: true, everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0, counted: false, scored: false, log: toCheckedLog(parsed.data), director: film.director };
  }

  // Scores stay hidden until the person rates, so a log without a rating gets none back.
  const rated = parsed.data.rating !== undefined;
  // The same question the film's page asks (everyonePlace), so the window and the page show one number.
  const usual = rated ? usualRatingOf(film) : null;

  return {
    ok: true,
    everyoneScore: usual ? (usual.from === "tmdb" ? toOneDecimal(usual.value) : usual.value) : null,
    everyoneFromTmdb: usual?.from === "tmdb",
    ratingCount: film.ratingCount,
    counted: countsTowardEveryone(parsed.data),
    scored: true,
    log: toCheckedLog(parsed.data),
    director: film.director,
  };
}

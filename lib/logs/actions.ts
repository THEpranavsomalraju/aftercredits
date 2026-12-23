"use server";

import { isSignedIn } from "@/lib/auth/session";
import { toOneDecimal, usualRatingOf } from "@/lib/calls/guess";
import { isLiveSite } from "@/lib/env";
import { getFilm } from "@/lib/films/source";
import { countsTowardEveryone, logSchema, type LogInput } from "./log";
import type { MyLog } from "./mine";

export type SaveLogResult =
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

/** A checked log in the shape the person's own log keeps it: a choice that is "no" is left out. */
export type CheckedLog = Pick<MyLog, "rating" | "text" | "howWatched" | "cut" | "versionNote" | "where" | "watchedWith" | "didNotFinish" | "onlyMe" | "spoilers">;

function toCheckedLog(log: LogInput): CheckedLog {
  const { filmId, didNotFinish, onlyMe, spoilers, ...rest } = log;
  void filmId;
  // Left out, not set to undefined, so the log reads the same before and after it is kept.
  const kept = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)) as typeof rest;
  return {
    ...kept,
    ...(didNotFinish && { didNotFinish: true as const }),
    ...(onlyMe && { onlyMe: true as const }),
    ...(spoilers && { spoilers: true as const }),
  };
}

/**
 * Checks a person's log of one film: a rating, unless they did not finish it, and what they wrote.
 *
 * The film is saved in our database, where there is one (getFilm). The log itself is not stored yet: the server
 * hands the checked log back, and the browser keeps it in the person's own log (lib/logs/store.ts), where the
 * Log API (#21) will take over.
 */
export async function saveLog(input: unknown): Promise<SaveLogResult> {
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

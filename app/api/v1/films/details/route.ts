import type { NextRequest } from "next/server";
import { CHECK_WHAT_YOU_SENT, refuse } from "@/lib/api/answers";
import { whoIsAsking } from "@/lib/auth/session";
import { signInFirst } from "@/lib/auth/sign-in-first";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { filmDetailsAskedSchema, type FilmDetailsAnswer } from "@/lib/double-bills/details";
import { getFilmDetails } from "@/lib/films/bill-details";
import { refuseOverLimit } from "@/lib/limits";
import { filmsToFetch } from "@/lib/logs/films";

/**
 * The director and running time of a few films, by their TMDB ids: /api/v1/films/details?ids=27205,1398
 * A person's double bills ask it once for each film found by search, which carries neither, and then keep the
 * answer with the bill (lib/double-bills/use-bill-details.ts).
 *
 * Each film answers with its director ("" when it has none) and its running time in minutes (0 when not known).
 * A film that could not be looked up just now is named in `unavailable`. A film that is not one is in neither.
 */
export async function GET(request: NextRequest) {
  // 1. Who is asking? Only a signed-in person can make us ask TMDB or save a film.
  const asker = await whoIsAsking();
  if (!asker.signedIn) return signInFirst();

  const over = await refuseOverLimit("film-details", asker.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const asked = filmDetailsAskedSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!asked.success) return refuse(400, CHECK_WHAT_YOU_SENT);
  const ids = [...new Set(asked.data.ids)];

  // 3. Do the work.
  try {
    if (databaseConfigured()) {
      // A film we do not have is fetched from TMDB, and that has a limit of its own.
      const overFilms = await refuseOverLimit("films-fetch", asker.id, { cost: await filmsToFetch(ids) });
      if (overFilms) return overFilms;
    }
    return Response.json((await getFilmDetails(ids)) satisfies FilmDetailsAnswer);
  } catch (error) {
    logDatabaseFailure(error);
    return refuse(503, "The films’ details didn’t load. Try again.");
  }
}

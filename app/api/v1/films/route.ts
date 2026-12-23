import type { NextRequest } from "next/server";
import { z } from "zod";
import { whoIsAsking } from "@/lib/auth/session";
import { signInFirst } from "@/lib/auth/sign-in-first";
import { FILMS_MAX_PAGES, LOG_PICK_COUNT, SEARCH_MAX_CHARS } from "@/lib/config";
import { filmQuerySchema } from "@/lib/films/query";
import { findFilms } from "@/lib/films/search";
import type { FilmSearchAnswer } from "@/lib/films/types";
import { refuseOverLimit } from "@/lib/limits";

const askedSchema = z.object({
  q: z.string().trim().max(SEARCH_MAX_CHARS).default(""),
  page: z.coerce.number().int().min(1).max(FILMS_MAX_PAGES).default(1),
});

/**
 * Films for what a person typed in the log window or a film picker: /api/v1/films?q=stalker&page=2
 * Each page adds LOG_PICK_COUNT films to the ones before it. With nothing typed it is the films that matter now.
 * No scores are sent.
 *
 * It is a route and not a server action, because the browser sends actions one at a time. A search as
 * a person types has to be able to drop the question before and ask the next one at once.
 */
export async function GET(request: NextRequest) {
  const asker = await whoIsAsking();
  if (!asker.signedIn) return signInFirst();

  // Each new search asks TMDB, which the whole site shares.
  const over = await refuseOverLimit("search", asker.id);
  if (over) return over;

  const asked = askedSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!asked.success) return Response.json({ error: "Check what you sent." }, { status: 400 });

  const found = await findFilms(filmQuerySchema.parse(asked.data), LOG_PICK_COUNT);
  if (!found.ok) return Response.json({ error: "The search didn’t load. Try again." }, { status: 502 });

  return Response.json({ films: found.films, more: found.more } satisfies FilmSearchAnswer);
}

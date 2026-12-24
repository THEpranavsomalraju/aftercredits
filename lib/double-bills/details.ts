import { z } from "zod";
import { DOUBLE_BILL_DIRECTOR_MAX_CHARS, FILM_DETAILS_BATCH_MAX } from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import type { DoubleBill, PairedFilm } from "./model";

// The director and running time of the films on a double bill. A film found by search carries neither, so the
// profile asks /api/v1/films/details for them, once for each film, and keeps the answer with the bill.
// Everything here is a plain function of what it is given: nothing asks the network or reads the browser.

/** What the route is asked: /api/v1/films/details?ids=27205,1398. TMDB's ids, with commas between. */
export const filmDetailsAskedSchema = z.object({
  ids: z
    .string()
    .max(FILM_DETAILS_BATCH_MAX * 12)
    .transform((text) => text.split(",").map(Number))
    .pipe(z.array(tmdbIdSchema).min(1).max(FILM_DETAILS_BATCH_MAX)),
});

/** One film's details. The director is "" and the running time 0 when the film has none. */
const filmDetailSchema = z.object({
  tmdbId: tmdbIdSchema,
  /** Two directors are one line: "Ana Reyes and Jun Sato". */
  director: z.string(),
  /** In minutes. */
  runtime: z.number().int().min(0),
});

/**
 * What the route answers. A film in `unavailable` could not be looked up just now, and asking again later may
 * work. A film that was asked for and is in neither is not a film we can show, so asking again is no use.
 */
export const filmDetailsAnswerSchema = z.object({
  films: z.array(filmDetailSchema),
  unavailable: z.array(tmdbIdSchema),
});

export type FilmDetail = z.infer<typeof filmDetailSchema>;
export type FilmDetailsAnswer = z.infer<typeof filmDetailsAnswerSchema>;

/** True when a bill's film still has a detail to ask for: it is a real film, and nobody has asked for it yet. */
function needsDetails(film: PairedFilm): boolean {
  if (film.tmdbId === undefined || film.detailsChecked) return false;
  return !film.director || !film.runtime;
}

/** The TMDB ids to ask for, for these bills: each film that lacks a director or a running time, once. */
export function filmsToAsk(bills: DoubleBill[]): number[] {
  const ids = bills.flatMap((bill) => [bill.first, bill.second]).flatMap((film) => (needsDetails(film) && film.tmdbId ? [film.tmdbId] : []));
  return [...new Set(ids)];
}

/** The ids in groups small enough for one request each. */
export function inRequests(ids: number[]): number[][] {
  const requests: number[][] = [];
  for (let at = 0; at < ids.length; at += FILM_DETAILS_BATCH_MAX) requests.push(ids.slice(at, at + FILM_DETAILS_BATCH_MAX));
  return requests;
}

/**
 * A film with what was found out about it. What the film already says is kept: an answer only fills what is
 * missing. A film that was asked for and answered is marked, so it is never asked for again, even when the
 * answer had no director or no running time to give. A film that could not be looked up comes back as it was.
 */
export function withDetails<Film extends PairedFilm>(film: Film, asked: number[], answer: FilmDetailsAnswer): Film {
  if (film.tmdbId === undefined || !asked.includes(film.tmdbId) || answer.unavailable.includes(film.tmdbId)) return film;
  if (!needsDetails(film)) return film;
  const found = answer.films.find((one) => one.tmdbId === film.tmdbId);
  const director = film.director || found?.director.trim().slice(0, DOUBLE_BILL_DIRECTOR_MAX_CHARS).trim();
  const runtime = film.runtime || found?.runtime;
  return { ...film, ...(director && { director }), ...(runtime && { runtime }), detailsChecked: true };
}

/**
 * The bills with the answer's details filled in, wherever a film that was asked for appears. The very same bills
 * come back when nothing changed, so the caller can tell.
 */
export function fillDetails(bills: DoubleBill[], asked: number[], answer: FilmDetailsAnswer): DoubleBill[] {
  let changed = false;
  const filled = bills.map((bill) => {
    const first = withDetails(bill.first, asked, answer);
    const second = withDetails(bill.second, asked, answer);
    if (first === bill.first && second === bill.second) return bill;
    changed = true;
    return { ...bill, first, second };
  });
  return changed ? filled : bills;
}

/** True while a bill's running time may still arrive: one of its films has none and has not been asked for. */
export function runtimePending(bill: DoubleBill): boolean {
  return [bill.first, bill.second].some((film) => !film.runtime && needsDetails(film));
}

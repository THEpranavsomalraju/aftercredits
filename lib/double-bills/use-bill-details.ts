"use client";

import { useEffect, useRef } from "react";
import { filmDetailsAnswerSchema, filmsToAsk, inRequests, type FilmDetailsAnswer } from "./details";
import type { DoubleBill } from "./model";

/** Asks for the details of a few films. Null when the answer did not come, for whatever reason. */
export type AskDetails = (tmdbIds: number[]) => Promise<FilmDetailsAnswer | null>;

/** Asks the site for the details of these films (app/api/v1/films/details). Never throws. */
export const askSite: AskDetails = async (tmdbIds) => {
  try {
    const response = await fetch(`/api/v1/films/details?${new URLSearchParams({ ids: tmdbIds.join(",") })}`);
    if (!response.ok) return null;
    return filmDetailsAnswerSchema.safeParse(await response.json()).data ?? null;
  } catch {
    return null;
  }
};

/**
 * Asks for the director and running time of every film on these bills that lacks one, and hands each answer to
 * `keep` with the films it was for. A film on two bills is asked for once. A film in `asked` is left alone, and
 * every film asked for is put there, so one visit never asks twice, whatever the answer. A request that fails
 * keeps nothing, so the film is asked for again on a later visit. Never throws.
 */
export async function askForMissing(
  bills: DoubleBill[],
  asked: Set<number>,
  ask: AskDetails,
  keep: (tmdbIds: number[], answer: FilmDetailsAnswer) => void,
): Promise<void> {
  const ids = filmsToAsk(bills).filter((id) => !asked.has(id));
  for (const id of ids) asked.add(id);
  for (const request of inRequests(ids)) {
    const answer = await ask(request).catch(() => null);
    if (answer) keep(request, answer);
  }
}

/**
 * Fills in the director and running time of the bills on show. Bills behind "Show all" are asked for when they
 * are shown. What arrives is kept with the bills (see `keep`), so the next visit asks for nothing.
 */
export function useBillDetails(shown: DoubleBill[], keep: (tmdbIds: number[], answer: FilmDetailsAnswer) => void, ask: AskDetails = askSite) {
  // The films asked for since this screen opened.
  const asked = useRef(new Set<number>());
  // The effect runs again only when the films to ask for change, not on every drawing.
  const missing = filmsToAsk(shown).join(",");
  const latest = useRef({ shown, keep, ask });
  useEffect(() => {
    latest.current = { shown, keep, ask };
  });
  useEffect(() => {
    if (missing === "") return;
    const now = latest.current;
    void askForMissing(now.shown, asked.current, now.ask, now.keep);
  }, [missing]);
}

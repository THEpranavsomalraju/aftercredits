"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { HIDE_SCORES_COOKIE, HIDE_SCORES_COOKIE_MAX_AGE_SECONDS } from "@/lib/config";
import { HIDE_SCORES_ON } from "./hide-scores";

const hideScoresSchema = z.boolean();

/**
 * Turns "Hide scores until I ask" on or off for this browser.
 * Anyone may set it, signed in or not: it changes only what their own browser shows.
 * Changing the cookie makes Next.js draw the page again with the new choice.
 */
export async function setHideScores(input: unknown): Promise<{ ok: boolean }> {
  const hide = hideScoresSchema.safeParse(input);
  if (!hide.success) return { ok: false };

  const cookieStore = await cookies();
  if (hide.data) {
    cookieStore.set(HIDE_SCORES_COOKIE, HIDE_SCORES_ON, {
      maxAge: HIDE_SCORES_COOKIE_MAX_AGE_SECONDS,
      sameSite: "lax",
      path: "/",
    });
  } else {
    cookieStore.delete(HIDE_SCORES_COOKIE);
  }
  return { ok: true };
}

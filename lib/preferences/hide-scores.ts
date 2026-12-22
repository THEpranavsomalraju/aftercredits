import { z } from "zod";

/** What the cookie holds while "Hide scores until I ask" is on. When it is off there is no cookie. */
export const HIDE_SCORES_ON = "on";

const cookieValueSchema = z.literal(HIDE_SCORES_ON);

/** True when the cookie says to hide scores. A missing cookie, or any other value, means off. */
export function parseHideScores(cookieValue: unknown): boolean {
  return cookieValueSchema.safeParse(cookieValue).success;
}

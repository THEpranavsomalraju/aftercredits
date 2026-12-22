import { cookies } from "next/headers";
import { HIDE_SCORES_COOKIE } from "@/lib/config";
import { parseHideScores } from "./hide-scores";

/** Whether this browser asked to hide scores. Reading the cookie makes this known only per request. */
export async function readHideScores(): Promise<boolean> {
  const cookieStore = await cookies();
  return parseHideScores(cookieStore.get(HIDE_SCORES_COOKIE)?.value);
}

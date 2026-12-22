import { demoFilms } from "@/lib/demo/films";
import { demoLogs } from "@/lib/demo/logs";
import { demoFollowing } from "@/lib/demo/people";
import { isLiveSite } from "@/lib/env";
import { groupByMonth, type LogMonth } from "./months";

export type Profile = {
  filmCount: number;
  followingCount: number;
  /** Every film they logged, grouped by month. */
  months: LogMonth[];
};

/**
 * The signed-in person's own profile.
 *
 * For now this is the demo's made-up log, on laptops and preview links only.
 * The live site gets an empty profile. The Log API (#21) replaces the inside
 * of this function.
 */
export async function getMyProfile(): Promise<Profile> {
  if (isLiveSite()) return { filmCount: 0, followingCount: 0, months: [] };
  return { filmCount: demoLogs.length, followingCount: demoFollowing.length, months: groupByMonth(demoLogs, demoFilms) };
}

import { demoThanksForLogs } from "@/lib/demo/logs";
import { isLiveSite } from "@/lib/env";
import { thanksSchema } from "./model";

/**
 * Who thanked the signed-in person for each of their own reviews, by log id. It is given to the
 * writer and to nobody else, one review at a time: never a sum across reviews, never on a
 * profile, and nothing may be ordered by it.
 *
 * For now these are the demo's made-up names for the stand-in log, on laptops and preview
 * links only. The live site has none, because a thank stays in its reader's browser
 * until the database holds it. The API replaces the inside of this function.
 */
export async function getThanksForMine(): Promise<Record<string, string[]>> {
  if (isLiveSite()) return {};
  return Object.fromEntries(Object.entries(demoThanksForLogs).map(([id, names]) => [id, thanksSchema.parse(names)]));
}

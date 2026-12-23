import { demoSaidAboutLogs } from "@/lib/demo/logs";
import { isLiveSite } from "@/lib/env";
import { saidTotalsSchema, type SaidTotals } from "./model";

/**
 * What readers said about the signed-in person's own reviews, by log id. It is given to the
 * writer and to nobody else, and nothing may be ordered by it.
 *
 * For now these are the demo's made-up numbers for the stand-in log, on laptops and preview
 * links only. The live site has none, because appreciations stay in each reader's browser
 * until the database holds them. The API replaces the inside of this function.
 */
export async function getSaidAboutMine(): Promise<Record<string, SaidTotals>> {
  if (isLiveSite()) return {};
  return Object.fromEntries(Object.entries(demoSaidAboutLogs).map(([id, totals]) => [id, saidTotalsSchema.parse(totals)]));
}

import { demoLogs } from "@/lib/demo/logs";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { toExportLogs, type ExportLog } from "./build";

/**
 * Every log of the signed-in person, private ones included, ready for "Download everything".
 *
 * THIS IS THE SEAM for logs in the download. Like the profile (lib/profile/source.ts),
 * it is the demo's made-up log for now, on laptops and preview links only, and
 * the live site gets none. The Log API (#21) replaces the inside of this
 * function, and must check that the logs belong to the person asking.
 */
export async function getMyLogsToExport(): Promise<ExportLog[]> {
  if (isLiveSite()) return [];
  return toExportLogs(demoLogs, await getDevFilms());
}

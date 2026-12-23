"use client";

import { useMemo } from "react";
import type { LogSurroundings } from "./source";
import { useMyLogs } from "./use-my-logs";
import { toCatalogue } from "./view";

/**
 * The person's logs together with what the server knows about their films: the one thing
 * every screen that draws logs starts from. `around` comes from getLogSurroundings.
 */
export function useLogsAround(around: LogSurroundings) {
  const mine = useMyLogs(around.standIn);
  const catalogue = useMemo(() => toCatalogue(around.films, around.everyFilmHasPage), [around.films, around.everyFilmHasPage]);
  return { ...mine, catalogue };
}

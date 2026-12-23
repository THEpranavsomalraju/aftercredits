import type { Film, Log } from "@/lib/films/types";

export type LogEntry = { log: Log; film: Film };

/** One month of a person's log, newest day first. `month` is year-month: "2025-12". */
export type LogMonth = { month: string; entries: LogEntry[] };

/**
 * Turns a person's logs into the list on their profile: newest first, grouped
 * by month. A log whose film we no longer have is left out.
 */
export function groupByMonth(logs: Log[], films: Film[]): LogMonth[] {
  const months: LogMonth[] = [];
  const newestFirst = [...logs].sort((a, b) => b.watchedOn.localeCompare(a.watchedOn));

  for (const log of newestFirst) {
    const film = films.find((one) => one.id === log.filmId);
    if (!film) continue;

    const month = log.watchedOn.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.entries.push({ log, film });
    else months.push({ month, entries: [{ log, film }] });
  }
  return months;
}

/** The newest few logs of a list that groupByMonth made, newest first. */
export function newestEntries(months: LogMonth[], count: number): LogEntry[] {
  return months.flatMap((month) => month.entries).slice(0, count);
}

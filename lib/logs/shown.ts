import { LOG_PAGE_SIZE } from "@/lib/config";
import { countByDecade, decadeOf } from "@/lib/import/stats";
import { countFilms, newestFirst, type MyLog } from "./mine";

// Which logs "Your log" shows, and in what order. A long history is shown a page at a time.
// Plain functions of the logs, so they work the same when the logs come from the database (#21).

/** The ways the log can be ordered. The id is kept in the page, and the label is what people read. */
export const LOG_ORDERS = [
  { id: "watched", label: "Watch date" },
  { id: "rating", label: "Rating" },
] as const;

export type LogOrder = (typeof LOG_ORDERS)[number]["id"];

/**
 * A copy of the logs in one order: newest watch date first, or highest rating first.
 * A log without a watch date or a rating goes last. Logs that tie on rating go newest first.
 */
export function orderLogs(logs: MyLog[], order: LogOrder): MyLog[] {
  if (order === "rating") return [...logs].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || newestFirst(a, b));
  return [...logs].sort(newestFirst);
}

/** The release decades that have at least one logged film, newest first: [2020, 2010, 1990]. */
export function logDecades(logs: MyLog[]): number[] {
  return countByDecade(logs.map((log) => log.film.year ?? null))
    .filter(({ count }) => count > 0)
    .map(({ decade }) => decade)
    .reverse();
}

/**
 * The newest few logs by watch date, for "Recently watched" near the top of the profile.
 * A log with no watch date is left out: nobody can say it was recent.
 */
export function newestLogs(logs: MyLog[], count: number): MyLog[] {
  const dated = logs.filter((log) => log.watchedOn !== undefined);
  return orderLogs(dated, "watched").slice(0, Math.max(0, count));
}

export type LogView = {
  order: LogOrder;
  /** A decade's first year, to show only films released in it, or null for every film. */
  decade: number | null;
  /** How many pages to show. Each "Show more" adds one. */
  pages: number;
};

/** The year a log was watched in, or null when it has no watch date. */
function watchYear(log: MyLog): number | null {
  return log.watchedOn === undefined ? null : Number(log.watchedOn.slice(0, 4));
}

/** One year of a log: the year, and how many different films were watched in it. */
export type LogYear = { year: number; films: number };

/**
 * The years a person watched films in, newest first, each with how many different films.
 * A log with no watch date is in no year.
 */
export function logYears(logs: MyLog[]): LogYear[] {
  const byYear = new Map<number, MyLog[]>();
  for (const log of logs) {
    const year = watchYear(log);
    if (year === null) continue;
    byYear.set(year, [...(byYear.get(year) ?? []), log]);
  }
  return [...byYear.entries()].sort(([a], [b]) => b - a).map(([year, inYear]) => ({ year, films: countFilms(inYear) }));
}

/**
 * The logs to draw, and how many there are in all once narrowed.
 * A film with no year is in no decade, so its logs only show when no decade is chosen.
 */
export function shownLogs(logs: MyLog[], view: LogView): { logs: MyLog[]; total: number } {
  const narrowed =
    view.decade === null ? logs : logs.filter((log) => log.film.year !== undefined && decadeOf(log.film.year) === view.decade);
  return { logs: orderLogs(narrowed, view.order).slice(0, view.pages * LOG_PAGE_SIZE), total: narrowed.length };
}

/** One month of a log. `month` is year-month, "2025-12", or "" for the logs with no watch date. */
export type LogMonth<Log = MyLog> = { month: string; logs: Log[] };

/**
 * Logs that are already newest first, split where the month changes. The logs with no watch date come last, together.
 * Any log with a watch day will do: a person's own, or one of someone else's as a reader is shown it.
 */
export function byMonth<Log extends { watchedOn?: string }>(logs: Log[]): LogMonth<Log>[] {
  const months: LogMonth<Log>[] = [];
  for (const log of logs) {
    const month = log.watchedOn?.slice(0, 7) ?? "";
    const last = months.at(-1);
    if (last?.month === month) last.logs.push(log);
    else months.push({ month, logs: [log] });
  }
  return months;
}

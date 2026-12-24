/** A score with one decimal place: 4 becomes "4.0". */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

/** A rating a person gave or called, as they would say it: 4 stays "4" and 3.5 stays "3.5". */
export function formatRating(rating: number): string {
  return String(rating);
}

/** A count with thousands separators: 21906 becomes "21,906". */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

/** How many films, in words: "1 film" or "1,204 films". The space does not break, so the two stay on one line. */
export function formatFilmCount(count: number): string {
  return `${formatCount(count)}\u00a0${count === 1 ? "film" : "films"}`;
}

const monthAndDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A day without its year: "2025-12-19" becomes "Dec 19". */
export function formatDay(day: string): string {
  return monthAndDay.format(new Date(`${day}T00:00:00Z`));
}

const dayAndYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A day with its year, kept short: "2025-12-19" becomes "Dec 19, 2025". */
export function formatDayAndYear(day: string): string {
  return dayAndYear.format(new Date(`${day}T00:00:00Z`));
}

const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A day written out in full: "1954-08-25" becomes "25 August 1954". */
export function formatFullDate(day: string): string {
  return fullDate.format(new Date(`${day}T00:00:00Z`));
}

const weekdayParts = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * A day with its weekday, as a heading over what happened on it: "2026-12-21" becomes "Monday 21 December".
 * The year is said only when it is not `thisYear`. Put together from its parts, so the server and every browser
 * write it the same way.
 */
export function formatWeekday(day: string, thisYear?: number): string {
  const parts = weekdayParts.formatToParts(new Date(`${day}T00:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((one) => one.type === type)?.value ?? "";
  const words = `${part("weekday")} ${part("day")} ${part("month")}`;
  return Number(part("year")) === thisYear ? words : `${words} ${part("year")}`;
}

const monthAndYear = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** A month by name: "2025-12" becomes "December 2025". */
export function formatMonth(month: string): string {
  return monthAndYear.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * A runtime in hours and minutes: 164 becomes "2h 44m", 44 becomes "44m", and 120 becomes "2h".
 * A runtime of 0 means we do not know it, and gives "" so nothing is shown.
 */
export function formatRuntime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (rest > 0) parts.push(`${rest}m`);
  return parts.join(" ");
}

/** The same runtime in full words, for screen readers: 164 becomes "2 hours 44 minutes". */
export function runtimeInWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours > 0) parts.push(hours === 1 ? "1 hour" : `${hours} hours`);
  if (rest > 0) parts.push(rest === 1 ? "1 minute" : `${rest} minutes`);
  return parts.join(" ");
}

/** How long to wait, in words, rounded up: "40 seconds", "1 minute", "12 minutes", "1 hour". */
export function formatWait(seconds: number): string {
  const said = (count: number, unit: string) => `${formatCount(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (seconds < 60) return said(Math.max(1, Math.ceil(seconds)), "second");
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? said(minutes, "minute") : said(Math.ceil(minutes / 60), "hour");
}

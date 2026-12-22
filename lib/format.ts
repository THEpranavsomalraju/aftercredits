/** A score with one decimal place: 4 becomes "4.0". */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

/** A count with thousands separators: 21906 becomes "21,906". */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

const monthAndDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A day without its year: "2025-12-19" becomes "Dec 19". */
export function formatDay(day: string): string {
  return monthAndDay.format(new Date(`${day}T00:00:00Z`));
}

const monthAndYear = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** A month by name: "2025-12" becomes "December 2025". */
export function formatMonth(month: string): string {
  return monthAndYear.format(new Date(`${month}-01T00:00:00Z`));
}

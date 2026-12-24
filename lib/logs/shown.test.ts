import { describe, expect, it } from "vitest";
import { LOG_PAGE_SIZE } from "@/lib/config";
import type { LogFilm, MyLog } from "./mine";
import { byMonth, LOG_ORDERS, logDecades, logYears, newestLogs, orderLogs, shownLogs } from "./shown";

// Every film and log here is made up.
const NOW = "2026-12-22T10:00:00.000Z";

const film = (n: number, year?: number): LogFilm => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, ...(year !== undefined && { year }) });
const log = (id: string, of: LogFilm, more: Partial<MyLog> = {}): MyLog => ({ id, film: of, text: "", loggedAt: NOW, ...more });
const ids = (logs: MyLog[]) => logs.map((one) => one.id);

const logs: MyLog[] = [
  log("spring", film(1, 2019), { watchedOn: "2026-03-01", rating: 3 }),
  log("undated", film(2, 1987), { rating: 5 }),
  log("winter", film(3, 2022), { watchedOn: "2025-12-30", rating: 5 }),
  log("unrated", film(4), { watchedOn: "2026-03-09" }),
  log("autumn", film(5, 1994), { watchedOn: "2025-10-10", rating: 0.5 }),
];

describe("LOG_ORDERS", () => {
  it("offers the watch date first, then the rating", () => {
    expect(LOG_ORDERS.map((order) => order.id)).toEqual(["watched", "rating"]);
  });
});

describe("orderLogs", () => {
  it("puts the newest watch date first, and a log with no watch date last", () => {
    expect(ids(orderLogs(logs, "watched"))).toEqual(["unrated", "spring", "winter", "autumn", "undated"]);
  });

  it("puts the highest rating first, equal ratings newest first, and a log with no rating last", () => {
    expect(ids(orderLogs(logs, "rating"))).toEqual(["winter", "undated", "spring", "autumn", "unrated"]);
  });

  it("hands back a copy, and leaves the list it was given as it was", () => {
    const before = ids(logs);
    expect(orderLogs(logs, "watched")).not.toBe(logs);
    expect(ids(logs)).toEqual(before);
  });
});

describe("newestLogs", () => {
  it("gives the newest few by watch date", () => {
    expect(ids(newestLogs(logs, 3))).toEqual(["unrated", "spring", "winter"]);
  });

  it("leaves out a log with no watch date, however many are asked for", () => {
    expect(ids(newestLogs(logs, 99))).toEqual(["unrated", "spring", "winter", "autumn"]);
    expect(newestLogs([log("undated", film(2))], 4)).toEqual([]);
  });

  it("gives none when none are asked for, or there are none", () => {
    expect(newestLogs(logs, 0)).toEqual([]);
    expect(newestLogs([], 4)).toEqual([]);
  });
});

describe("logDecades", () => {
  it("lists the release decades that have a logged film, newest first", () => {
    expect(logDecades(logs)).toEqual([2020, 2010, 1990, 1980]);
  });

  it("leaves out a decade in between with no film, and a film with no year", () => {
    expect(logDecades([log("a", film(1, 1961)), log("b", film(2, 2001)), log("c", film(3))])).toEqual([2000, 1960]);
    expect(logDecades([log("c", film(3))])).toEqual([]);
    expect(logDecades([])).toEqual([]);
  });
});

describe("shownLogs", () => {
  it("shows every log, in order, when there is less than a page of them", () => {
    expect(shownLogs(logs, { order: "watched", decade: null, pages: 1 })).toEqual({ logs: orderLogs(logs, "watched"), total: logs.length });
  });

  it("shows only the films released in the chosen decade, and counts only those", () => {
    const shown = shownLogs([...logs, log("spring-again", film(1, 2019), { watchedOn: "2024-01-01" })], { order: "watched", decade: 2010, pages: 1 });
    expect(ids(shown.logs)).toEqual(["spring", "spring-again"]);
    expect(shown.total).toBe(2);
  });

  it("never shows a film with no year once a decade is chosen", () => {
    expect(ids(shownLogs(logs, { order: "watched", decade: null, pages: 1 }).logs)).toContain("unrated");
    for (const decade of logDecades(logs)) {
      expect(ids(shownLogs(logs, { order: "watched", decade, pages: 1 }).logs)).not.toContain("unrated");
    }
  });

  it("shows a page at a time, and the total says how many there are in all", () => {
    const many = Array.from({ length: LOG_PAGE_SIZE * 2 + 7 }, (_, n) => log(`log-${n}`, film(n, 2000), { watchedOn: `2026-01-${String((n % 28) + 1).padStart(2, "0")}` }));
    const view = { order: "watched" as const, decade: null };

    const one = shownLogs(many, { ...view, pages: 1 });
    expect(one.logs).toHaveLength(LOG_PAGE_SIZE);
    expect(one.total).toBe(many.length);
    expect(one.logs).toEqual(orderLogs(many, "watched").slice(0, LOG_PAGE_SIZE));

    expect(shownLogs(many, { ...view, pages: 2 }).logs).toHaveLength(LOG_PAGE_SIZE * 2);
    expect(shownLogs(many, { ...view, pages: 3 }).logs).toHaveLength(many.length);
    expect(shownLogs(many, { ...view, pages: 9 }).logs).toHaveLength(many.length);
  });

  it("shows nothing for no logs", () => {
    expect(shownLogs([], { order: "rating", decade: null, pages: 1 })).toEqual({ logs: [], total: 0 });
  });
});

describe("logYears", () => {
  it("lists the years films were watched in, newest first, and counts a film watched twice in a year once", () => {
    const some = [
      log("a", film(1, 1990), { watchedOn: "2025-03-01" }),
      log("a-again", film(1, 1990), { watchedOn: "2025-06-01" }),
      log("b", film(2, 2001), { watchedOn: "2025-12-31" }),
      log("c", film(1, 1990), { watchedOn: "2023-01-01" }),
      log("d", film(4, 1990), { watchedOn: undefined }),
    ];
    expect(logYears(some)).toEqual([
      { year: 2025, films: 2 },
      { year: 2023, films: 1 },
    ]);
    expect(logYears([])).toEqual([]);
  });
});

describe("byMonth", () => {
  it("splits logs that are newest first where the month changes", () => {
    const months = byMonth(orderLogs(logs, "watched"));
    expect(months.map(({ month, logs: inMonth }) => [month, ids(inMonth)])).toEqual([
      ["2026-03", ["unrated", "spring"]],
      ["2025-12", ["winter"]],
      ["2025-10", ["autumn"]],
      ["", ["undated"]],
    ]);
  });

  it("keeps the logs with no watch date together, last", () => {
    const months = byMonth(orderLogs([log("a", film(1)), log("b", film(2), { watchedOn: "2026-03-01" }), log("c", film(3))], "watched"));
    expect(months.map(({ month, logs: inMonth }) => [month, inMonth.length])).toEqual([
      ["2026-03", 1],
      ["", 2],
    ]);
  });

  it("gives no months for no logs", () => {
    expect(byMonth([])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { demoLogs } from "@/lib/demo/logs";
import type { Log } from "@/lib/films/types";
import { groupByMonth, newestEntries } from "./months";

const log = (id: string, filmId: string, watchedOn: string): Log => ({ id, filmId, watchedOn, rating: 4, text: "" });

describe("groupByMonth", () => {
  it("keeps every log and puts the newest day first", () => {
    const days = groupByMonth(demoLogs, demoFilms).flatMap((month) => month.entries.map((entry) => entry.log.watchedOn));
    expect(days).toHaveLength(demoLogs.length);
    expect(days).toEqual([...days].sort().reverse());
  });

  it("groups by month, newest month first", () => {
    const months = groupByMonth(
      [log("a", "orbit", "2024-11-02"), log("b", "motel", "2025-01-09"), log("c", "bus", "2024-11-30")],
      demoFilms,
    );
    expect(months.map((month) => month.month)).toEqual(["2025-01", "2024-11"]);
    expect(months[1].entries.map((entry) => entry.log.id)).toEqual(["c", "a"]);
  });

  it("leaves out a log whose film is gone", () => {
    expect(groupByMonth([log("a", "no-such-film", "2025-01-01")], demoFilms)).toEqual([]);
  });

  it("is empty when nothing is logged", () => {
    expect(groupByMonth([], demoFilms)).toEqual([]);
  });
});

describe("newestEntries", () => {
  const months = groupByMonth(
    [log("a", "orbit", "2024-11-02"), log("b", "motel", "2025-01-09"), log("c", "bus", "2024-11-30")],
    demoFilms,
  );

  it("takes the newest logs, across months", () => {
    expect(newestEntries(months, 2).map((entry) => entry.log.id)).toEqual(["b", "c"]);
  });

  it("gives every log when there are fewer than asked for", () => {
    expect(newestEntries(months, 9)).toHaveLength(3);
    expect(newestEntries([], 3)).toEqual([]);
  });
});

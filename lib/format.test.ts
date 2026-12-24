import { describe, expect, it } from "vitest";
import {
  formatFilmCount,
  formatFullDate,
  formatRating,
  formatRuntime,
  formatWait,
  formatWeekday,
  runtimeInWords,
} from "@/lib/format";

describe("formatRuntime", () => {
  it("shows hours and minutes", () => {
    expect(formatRuntime(164)).toBe("2h 44m");
    expect(formatRuntime(61)).toBe("1h 1m");
  });

  it("shows only minutes under an hour", () => {
    expect(formatRuntime(44)).toBe("44m");
  });

  it("shows only hours exactly on the hour", () => {
    expect(formatRuntime(60)).toBe("1h");
    expect(formatRuntime(120)).toBe("2h");
  });

  it("shows nothing for an unknown runtime of 0", () => {
    expect(formatRuntime(0)).toBe("");
  });
});

describe("runtimeInWords", () => {
  it("spells out hours and minutes", () => {
    expect(runtimeInWords(164)).toBe("2 hours 44 minutes");
    expect(runtimeInWords(44)).toBe("44 minutes");
    expect(runtimeInWords(120)).toBe("2 hours");
  });

  it("says one hour and one minute without an s", () => {
    expect(runtimeInWords(60)).toBe("1 hour");
    expect(runtimeInWords(61)).toBe("1 hour 1 minute");
  });

  it("says nothing for an unknown runtime of 0", () => {
    expect(runtimeInWords(0)).toBe("");
  });
});

describe("formatFullDate", () => {
  it("writes the day, the month by name, and the year", () => {
    expect(formatFullDate("1954-08-25")).toBe("25 August 1954");
    expect(formatFullDate("2014-01-06")).toBe("6 January 2014");
  });
});

describe("formatWeekday", () => {
  it("writes the weekday, the day and the month, and the year only when it is another one", () => {
    expect(formatWeekday("2026-12-21", 2026)).toBe("Monday 21 December");
    expect(formatWeekday("2026-01-03", 2026)).toBe("Saturday 3 January");
    expect(formatWeekday("2025-12-31", 2026)).toBe("Wednesday 31 December 2025");
    expect(formatWeekday("2026-12-21")).toBe("Monday 21 December 2026");
  });
});

describe("formatFilmCount", () => {
  it("says one film, and any other number of films", () => {
    expect(formatFilmCount(1)).toBe("1\u00a0film");
    expect(formatFilmCount(0)).toBe("0\u00a0films");
    expect(formatFilmCount(1204)).toBe("1,204\u00a0films");
  });
});

describe("formatRating", () => {
  it("writes a rating the way a person says it", () => {
    expect(formatRating(4)).toBe("4");
    expect(formatRating(3.5)).toBe("3.5");
    expect(formatRating(0.5)).toBe("0.5");
  });
});

describe("formatWait", () => {
  it("says seconds under a minute, then minutes, then hours, each rounded up", () => {
    expect(formatWait(1)).toBe("1 second");
    expect(formatWait(0.2)).toBe("1 second");
    expect(formatWait(59)).toBe("59 seconds");
    expect(formatWait(60)).toBe("1 minute");
    expect(formatWait(61)).toBe("2 minutes");
    expect(formatWait(600)).toBe("10 minutes");
    expect(formatWait(3540)).toBe("59 minutes");
    expect(formatWait(3541)).toBe("1 hour");
    expect(formatWait(3600)).toBe("1 hour");
    expect(formatWait(3601)).toBe("2 hours");
  });
});

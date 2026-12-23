import { describe, expect, it } from "vitest";
import {
  formatFilmCount,
  formatFullDate,
  formatRating,
  formatRuntime,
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

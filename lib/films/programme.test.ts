import { describe, expect, it } from "vitest";
import { ANNIVERSARY_YEARS, FILMS_IN_CINEMAS_MAX_AGE_DAYS } from "@/lib/config";
import { indexOfDay, isShowingNow, pickOfDay, programmeFor, utcDay } from "./programme";
import { DIRECTORS, DOUBLE_BILLS, PLACES } from "./programme-pools";

const day = (date: string) => new Date(`${date}T12:00:00Z`);

describe("programmeFor", () => {
  it("gives the same programme to everyone on the same day", () => {
    expect(programmeFor(new Date("2026-12-23T00:00:00Z"))).toEqual(programmeFor(new Date("2026-12-23T23:59:59Z")));
  });

  it("goes by the day in UTC, whatever the clock on the wall says", () => {
    // Half past eleven at night on the 23rd in Los Angeles is already the 24th in UTC.
    const lateInLosAngeles = new Date("2026-12-23T23:30:00-08:00");
    expect(programmeFor(lateInLosAngeles)).toEqual(programmeFor(day("2026-12-24")));
    // Half past midnight on the 24th in Tokyo is still the 23rd in UTC.
    const earlyInTokyo = new Date("2026-12-24T00:30:00+09:00");
    expect(programmeFor(earlyInTokyo)).toEqual(programmeFor(day("2026-12-23")));
  });

  it("changes every layer from one day to the next", () => {
    const today = programmeFor(day("2026-12-23"));
    const tomorrow = programmeFor(day("2026-12-24"));
    expect(tomorrow.date).toBe("2026-12-24");
    expect(tomorrow.director).not.toEqual(today.director);
    expect(tomorrow.bill).not.toEqual(today.bill);
    expect(tomorrow.place).not.toEqual(today.place);
    expect(tomorrow.anniversary.years).not.toBe(today.anniversary.years);
  });

  it("picks from the pools, and counts the anniversary back from the day's own year", () => {
    const programme = programmeFor(day("2027-03-01"));
    expect(DIRECTORS).toContain(programme.director);
    expect(DOUBLE_BILLS).toContain(programme.bill);
    expect(PLACES).toContain(programme.place);
    expect(ANNIVERSARY_YEARS).toContain(programme.anniversary.years);
    expect(programme.anniversary.year).toBe(2027 - programme.anniversary.years);
  });

  it("gives each anniversary its turn, one a day, before any comes back", () => {
    const first = utcDay(day("2026-12-23"));
    const turns = Array.from({ length: 8 }, (_, n) => programmeFor(new Date((first + n) * 86_400_000)).anniversary.years);
    expect(new Set(turns.slice(0, 4)).size).toBe(ANNIVERSARY_YEARS.length);
    expect(turns.slice(4)).toEqual(turns.slice(0, 4));
  });

  it("never gives a layer the same pick two days running, over ten years", () => {
    const first = utcDay(day("2026-01-01"));
    let before = programmeFor(new Date(first * 86_400_000));
    for (let n = 1; n < 3650; n += 1) {
      const now = programmeFor(new Date((first + n) * 86_400_000));
      expect(now.director).not.toBe(before.director);
      expect(now.bill).not.toBe(before.bill);
      expect(now.place).not.toBe(before.place);
      expect(now.anniversary.years).not.toBe(before.anniversary.years);
      before = now;
    }
  });
});

describe("indexOfDay", () => {
  it.each([4, 52, 133, 154])("goes through a pool of %i once before anything comes back", (size) => {
    // Five trips through the pool, starting where a trip starts.
    for (let trip = 100; trip < 105; trip += 1) {
      const picked = Array.from({ length: size }, (_, place) => indexOfDay(size, trip * size + place, 7));
      expect(new Set(picked).size).toBe(size);
    }
  });

  it("goes through the pool in a different order each time", () => {
    const trip = (number: number) => Array.from({ length: 52 }, (_, place) => indexOfDay(52, number * 52 + place, 7));
    expect(trip(1)).not.toEqual(trip(2));
  });

  it("moves two pools of the same size out of step", () => {
    const days = Array.from({ length: 52 }, (_, n) => 20_000 + n);
    expect(days.map((one) => indexOfDay(52, one, 1))).not.toEqual(days.map((one) => indexOfDay(52, one, 2)));
  });

  it("is the same every time it is asked", () => {
    expect(indexOfDay(154, 20_810, 1)).toBe(indexOfDay(154, 20_810, 1));
    expect(pickOfDay(["a", "b", "c"], 5, 9)).toBe(pickOfDay(["a", "b", "c"], 5, 9));
  });

  it("refuses an empty pool", () => {
    expect(() => indexOfDay(0, 1, 1)).toThrow();
  });
});

describe("isShowingNow", () => {
  const today = "2026-12-23";

  it("keeps a film that came out today or lately", () => {
    expect(isShowingNow("2026-12-23", today)).toBe(true);
    expect(isShowingNow("2026-11-06", today)).toBe(true);
  });

  it("leaves out a film that is not out yet, though TMDB lists it", () => {
    expect(isShowingNow("2026-12-24", today)).toBe(false);
    expect(isShowingNow("2026-12-25", today)).toBe(false);
  });

  it("leaves out an old film that is back in cinemas", () => {
    expect(isShowingNow("2006-12-08", today)).toBe(false);
    expect(isShowingNow("2004-11-10", today)).toBe(false);
  });

  it("draws the line at FILMS_IN_CINEMAS_MAX_AGE_DAYS days", () => {
    const daysAgo = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
    expect(isShowingNow(daysAgo(FILMS_IN_CINEMAS_MAX_AGE_DAYS), today)).toBe(true);
    expect(isShowingNow(daysAgo(FILMS_IN_CINEMAS_MAX_AGE_DAYS + 1), today)).toBe(false);
  });
});

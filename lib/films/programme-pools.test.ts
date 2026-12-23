import { describe, expect, it } from "vitest";
import { FILMS_ROW_SIZE, PROGRAMME_BILL_LINE_MAX_CHARS, TMDB_ID_MAX } from "@/lib/config";
import { DIRECTORS, DOUBLE_BILLS, PLACES } from "./programme-pools";

// The shape of the pools. Whether each id is the person or film it says is checked against TMDB itself by
// scripts/check-programme.mjs, which needs the network and is run by hand after the file changes.

const isTmdbId = (id: number) => Number.isInteger(id) && id > 0 && id <= TMDB_ID_MAX;
const each = <Value>(values: Value[]) => new Set(values).size === values.length;

describe("the directors", () => {
  it("are at least 90, each once", () => {
    expect(DIRECTORS.length).toBeGreaterThanOrEqual(90);
    expect(each(DIRECTORS.map((director) => director.id))).toBe(true);
    expect(each(DIRECTORS.map((director) => director.name))).toBe(true);
  });

  it("each have a TMDB id and a name", () => {
    for (const director of DIRECTORS) {
      expect(isTmdbId(director.id), director.name).toBe(true);
      expect(director.name.trim(), String(director.id)).toBe(director.name);
      expect(director.name.length, String(director.id)).toBeGreaterThan(2);
    }
  });
});

describe("the double bills", () => {
  it("are at least 60, and no pair is there twice", () => {
    expect(DOUBLE_BILLS.length).toBeGreaterThanOrEqual(60);
    const pairs = DOUBLE_BILLS.map((bill) => bill.films.map((film) => film.id).sort((a, b) => a - b).join("+"));
    expect(each(pairs)).toBe(true);
  });

  it("each pair two different films, by TMDB id, with a title and a year", () => {
    for (const { films } of DOUBLE_BILLS) {
      expect(films).toHaveLength(2);
      expect(films[0].id).not.toBe(films[1].id);
      for (const film of films) {
        expect(isTmdbId(film.id), film.title).toBe(true);
        expect(film.title.length, String(film.id)).toBeGreaterThan(0);
        expect(film.year, film.title).toBeGreaterThanOrEqual(1888);
        expect(film.year, film.title).toBeLessThanOrEqual(2100);
      }
    }
  });

  it("no film is in two bills, so a week of bills is a week of different films", () => {
    expect(each(DOUBLE_BILLS.flatMap((bill) => bill.films.map((film) => film.id)))).toBe(true);
  });

  // docs/VOICE.md: plain, short, a sentence, with curved apostrophes, and none of the words that sell.
  it.each(DOUBLE_BILLS.map((bill) => bill.line))("says the link plainly: %s", (line) => {
    expect([...line].length).toBeLessThanOrEqual(PROGRAMME_BILL_LINE_MAX_CHARS);
    expect(line).toMatch(/^[A-ZÀ-Þ0-9]/);
    expect(line).toMatch(/[.?]$/);
    expect(line).not.toMatch(/['"!;:]|\s{2}|--|—/);
    expect(line).not.toMatch(
      /\b(just|simply|easily|seamless|journey|unlock|dive|elevate|curate|passion|cinephile|masterpiece|great|greatest|best|classic|brilliant|iconic|legendary|perfect|we|our)\b/i,
    );
  });

  it("no two bills share a line", () => {
    expect(each(DOUBLE_BILLS.map((bill) => bill.line))).toBe(true);
  });
});

describe("the places and times", () => {
  it("are at least 40, each once", () => {
    expect(PLACES.length).toBeGreaterThanOrEqual(40);
    expect(each(PLACES.map((place) => `${place.code} ${place.from} ${place.to}`))).toBe(true);
    expect(each(PLACES.map((place) => `${place.name} ${place.from} ${place.to}`))).toBe(true);
  });

  it("each name a country by TMDB's two-letter code and a run of years that has ended", () => {
    for (const place of PLACES) {
      expect(place.code, place.name).toMatch(/^[A-Z]{2}$/);
      expect(place.name.length, place.code).toBeGreaterThan(2);
      expect(place.from, place.name).toBeGreaterThanOrEqual(1888);
      expect(place.to, place.name).toBeGreaterThan(place.from);
      // Long enough for a row of films, and over, so the row does not change under a reader.
      expect(place.to - place.from + 1, place.name).toBeGreaterThanOrEqual(FILMS_ROW_SIZE - 1);
      expect(place.to, place.name).toBeLessThan(2020);
    }
  });
});

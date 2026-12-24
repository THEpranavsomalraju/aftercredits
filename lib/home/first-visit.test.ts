import { describe, expect, it } from "vitest";
import { HOME_CAROUSEL_SIZE, TMDB_AVERAGE_MIN_VOTES } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoPeople } from "@/lib/demo/people";
import type { BillLayer, ShowingFilm } from "@/lib/films/layers";
import { buildFirstVisit } from "./first-visit";

// What the first visitor's home page shows besides its words (#261). Every film here is made up.

const showing = (tmdbId: number, more: Partial<ShowingFilm> = {}): ShowingFilm => ({
  id: `tmdb-${tmdbId}`,
  tmdbId,
  title: `Film ${tmdbId}`,
  year: 2026,
  director: "Ana Reyes",
  accent: "#9dbbe2",
  poster: `https://image.tmdb.org/t/p/w500/${tmdbId}.jpg`,
  ...more,
});

const bill = { line: "Two of a kind.", films: [{ ...showing(1), runtime: 90 }, { ...showing(2), runtime: 100 }], minutes: 190 } satisfies BillLayer;
const LIVE = { live: true, hasToken: true };

describe("buildFirstVisit", () => {
  it("shows the films in cinemas and the double bill TMDB gave", () => {
    const films = [showing(10), showing(11)];
    const page = buildFirstVisit({ inCinemas: films, bill }, LIVE);
    expect(page.inCinemas).toBe(true);
    expect(page.films.map((film) => film.id)).toEqual(["tmdb-10", "tmdb-11"]);
    expect(page.bill).toBe(bill);
  });

  it("gives the first film whose TMDB average can stand as a score, in the words a film page uses, and none of our own numbers", () => {
    const films = [
      showing(10),
      showing(11, { tmdbRating: { average: 9, votes: TMDB_AVERAGE_MIN_VOTES - 1 } }),
      showing(12, { tmdbRating: { average: 7.8, votes: TMDB_AVERAGE_MIN_VOTES } }),
      showing(13, { tmdbRating: { average: 9.4, votes: 5000 } }),
    ];
    const { score, films: shown } = buildFirstVisit({ inCinemas: films, bill: null }, LIVE);
    expect(score).toEqual({ title: "Film 12", year: 2026, score: "3.9", source: "TMDB’s average, until enough people rate it here" });
    // The carousel's films carry no rating at all.
    for (const film of shown) expect(Object.keys(film).sort()).toEqual(["accent", "director", "id", "poster", "title", "tmdbId", "year"]);
  });

  it("has no score to show when no film has enough votes on TMDB", () => {
    expect(buildFirstVisit({ inCinemas: [showing(10)], bill: null }, LIVE).score).toBeNull();
  });

  it("stands the made-up films in only on a copy that is not live and has no TMDB token, as films alone", () => {
    const page = buildFirstVisit(null, { live: false, hasToken: false });
    expect(page.inCinemas).toBe(false);
    expect(page.films.map((film) => film.id)).toEqual(demoFilms.slice(0, HOME_CAROUSEL_SIZE).map((film) => film.id));
    expect(page.score).toBeNull();
    expect(page.bill).toBeNull();
    const sent = JSON.stringify(page);
    expect(sent).not.toMatch(/everyoneScore|ratingCount|synopsis/);
    for (const person of demoPeople) expect(sent).not.toContain(person.name);
  });

  it("shows no film at all on the live site when TMDB cannot be asked, and none where a token is set and TMDB failed", () => {
    expect(buildFirstVisit(null, { live: true, hasToken: false }).films).toEqual([]);
    expect(buildFirstVisit({ inCinemas: null, bill }, LIVE)).toEqual({ films: [], inCinemas: false, bill, score: null });
    expect(buildFirstVisit({ inCinemas: null, bill: null }, { live: false, hasToken: true }).films).toEqual([]);
  });
});

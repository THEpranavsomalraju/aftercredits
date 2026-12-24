import { describe, expect, it } from "vitest";
import {
  REVEAL_POSTERS_MAX,
  REVEAL_SLIT_ATLAS_WIDTH,
  REVEAL_SLIT_BEAT_NEIGHBOURS,
  REVEAL_SLIT_BEAT_POSTER_WIDTH_MAX,
  REVEAL_SLIT_LANE_POSTER_WIDTH,
  REVEAL_SLIT_POSTER_BYTES_MAX,
} from "@/lib/config";
import { atlasWidth, bestFirst, cropOf, focusOf, gainOf, heroOf, lanesOf, laneWidthOf, mayAskForMore, nearestWithPoster, posterFilms, posterOrder, wholeLane, type LaneFilm } from "./lanes";

/** A made-up log: `count` films, a few each year from 1950, rated by a fixed pattern. */
function log(count: number, rating: (index: number) => number | null = (index) => [3, 4, 2.5, 5, 3.5][index % 5]): LaneFilm[] {
  return Array.from({ length: count }, (_, index) => ({ year: 1950 + Math.floor((index * 75) / count), rating: rating(index), views: 1 }));
}
const all = () => true;

describe("the film the slit-scan starts from", () => {
  it("is the best rated, then the most seen, then the oldest", () => {
    const films: LaneFilm[] = [
      { year: 1960, rating: 4, views: 1 },
      { year: 1970, rating: 5, views: 1 },
      { year: 1980, rating: 5, views: 3 },
      { year: 1990, rating: null, views: 9 },
    ];
    expect(bestFirst(films)).toEqual([2, 1, 0, 3]);
    expect(heroOf(films, all)).toBe(2);
  });

  it("is the best rated film that has a poster, and the best rated when none of that rating has one", () => {
    const films = log(10, (index) => (index < 3 ? 5 : 3));
    expect(heroOf(films, (film) => film !== 0)).toBe(1);
    expect(heroOf(films, (film) => film > 2)).toBe(0);
    expect(heroOf([], all)).toBe(0);
  });
});

describe("the films in the middle of the screen when the posters are read", () => {
  it("are around the film the reveal started from, in a log short enough to be seen whole", () => {
    const films = log(10);
    expect(focusOf(films, 3)).toBe(3);
    expect(focusOf([films[0]], 0)).toBe(0);
  });

  it("stay inside the starting film's decade, away from the dark at its edge", () => {
    // 400 films, 53 or so a decade. The starting film is the first of the 1970s.
    const films = log(400);
    const first = films.findIndex((film) => film.year >= 1970);
    const focus = focusOf(films, first);
    expect(focus).toBeGreaterThan(first);
    expect(focus - first).toBeLessThan(12);
    expect(films[focus].year).toBeGreaterThanOrEqual(1970);
    expect(films[focus].year).toBeLessThan(1980);
    // One from the middle of the decade is itself the middle of the screen.
    expect(focusOf(films, first + 25)).toBe(first + 25);
  });

  it("are the middle of the longest decade when the starting film's own decade is too short to fill the screen", () => {
    const films: LaneFilm[] = [
      { year: 1931, rating: 5, views: 1 },
      { year: 1932, rating: 3, views: 1 },
      ...Array.from({ length: 300 }, (_, index) => ({ year: 2010 + (index % 10), rating: 3.5, views: 1 })).sort((a, b) => a.year - b.year),
    ];
    const focus = focusOf(films, 0);
    expect(films[focus].year).toBeGreaterThanOrEqual(2010);
    expect(Math.abs(focus - 152)).toBeLessThan(3);
  });
});

describe("which posters are asked for, and in which order", () => {
  it("asks for the starting film first, then the films around the middle of the screen, nearest first, then the rest from the best rated down", () => {
    const films = log(400);
    const hero = heroOf(films, all);
    const focus = focusOf(films, hero);
    const order = posterOrder(films, all);
    expect(order[0]).toEqual({ film: hero, near: true });
    const near = order.filter((one) => one.near).map((one) => one.film);
    expect(near).toContain(focus);
    expect(near.length).toBeLessThanOrEqual(2 * REVEAL_SLIT_BEAT_NEIGHBOURS + 2);
    for (const film of near.slice(1)) expect(Math.abs(film - focus)).toBeLessThanOrEqual(REVEAL_SLIT_BEAT_NEIGHBOURS);
    // Nearest first: how far each is from the middle never goes down by more than the two sides taking turns.
    const away = near.slice(near.indexOf(focus) + 1).map((film) => Math.abs(film - focus));
    expect(away).toEqual([...away].sort((a, b) => a - b));
    // The rest: never a lower rated film before a higher rated one.
    const rest = order.filter((one) => !one.near).map((one) => films[one.film].rating ?? 0);
    expect(rest).toEqual([...rest].sort((a, b) => b - a));
    expect(new Set(order.map((one) => one.film)).size).toBe(order.length);
  });

  it("asks for every film's poster in a log under the limit, and never for more than the limit", () => {
    expect(posterOrder(log(100), all)).toHaveLength(100);
    expect(posterOrder(log(1), all)).toEqual([{ film: 0, near: true }]);
    expect(posterOrder(log(1000), all)).toHaveLength(REVEAL_POSTERS_MAX);
    expect(posterOrder(log(3000), all)).toHaveLength(REVEAL_POSTERS_MAX);
    expect(posterOrder(log(50), all, 7)).toHaveLength(7);
    expect(posterOrder([], all)).toEqual([]);
  });

  it("leaves out a film with no poster, and gives its turn to the next", () => {
    const films = log(1000);
    const without = (film: number) => film % 4 !== 0;
    const order = posterOrder(films, without);
    expect(order).toHaveLength(REVEAL_POSTERS_MAX);
    expect(order.every((one) => without(one.film))).toBe(true);
    expect(posterOrder(films, () => false)).toEqual([]);
  });

  it("gives a card the same films the slit-scan asks for", () => {
    const films = log(1000);
    expect(posterFilms(films, all)).toEqual(posterOrder(films, all).map((one) => one.film));
    // A long log's lowest rated films are the ones left to their stored colour.
    const kept = new Set(posterFilms(films, all));
    const leftOut = films.filter((_, index) => !kept.has(index)).map((film) => film.rating ?? 0);
    const lowestKept = Math.min(...posterOrder(films, all).filter((one) => !one.near).map((one) => films[one.film].rating ?? 0));
    expect(Math.max(...leftOut)).toBeLessThanOrEqual(lowestKept);
  });
});

describe("how wide a poster is asked for", () => {
  const sizeFor = (pixels: number) => [92, 154, 185, 342].find((width) => width >= pixels) ?? 342;

  it("is the smallest size for a lane, whatever the screen", () => {
    expect(laneWidthOf(false, 400, sizeFor)).toBe(REVEAL_SLIT_LANE_POSTER_WIDTH);
  });

  it("is the size it is shown at for a film read as a poster, up to the limit", () => {
    expect(laneWidthOf(true, 120, sizeFor)).toBe(154);
    expect(laneWidthOf(true, 400, sizeFor)).toBe(sizeFor(REVEAL_SLIT_BEAT_POSTER_WIDTH_MAX));
  });
});

describe("the budget", () => {
  it("lets another poster be asked for only under both the count and the bytes", () => {
    expect(mayAskForMore(0, 0)).toBe(true);
    expect(mayAskForMore(REVEAL_POSTERS_MAX - 1, REVEAL_SLIT_POSTER_BYTES_MAX - 1)).toBe(true);
    expect(mayAskForMore(REVEAL_POSTERS_MAX, 0)).toBe(false);
    expect(mayAskForMore(0, REVEAL_SLIT_POSTER_BYTES_MAX)).toBe(false);
  });
});

describe("the one picture of all lanes", () => {
  it("is as wide as asked, or as wide as the graphics card can hold, and not made at all when that is too narrow", () => {
    expect(atlasWidth(16384)).toBe(REVEAL_SLIT_ATLAS_WIDTH);
    expect(atlasWidth(2048)).toBe(2048);
    expect(atlasWidth(1024)).toBeNull();
  });

  it("packs every film side by side in the strip's own order and proportions", () => {
    const lines = [
      { u: 0, w: 0.25 },
      { u: 0.25, w: 0.25 },
      { u: 0.6, w: 0.4 },
    ];
    expect(lanesOf(lines, 4096)).toEqual([
      { x: 0, w: 1024 },
      { x: 1024, w: 1024 },
      { x: 0.6 * 4096, w: 0.4 * 4096 },
    ]);
    // Three thousand lanes still fit, each narrower than a pixel or two, none past the edge.
    const many = lanesOf(Array.from({ length: 3000 }, (_, index) => ({ u: index / 3000, w: 1 / 3000 })), 4096);
    expect(many[2999].x + many[2999].w).toBeCloseTo(4096, 6);
    expect(many.every((lane, index) => index === 0 || lane.x >= many[index - 1].x)).toBe(true);
  });
});

describe("the part of its poster a lane shows", () => {
  it("is the whole poster for a film rated four", () => {
    expect(cropOf(1)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(wholeLane(30, 4)).toBeCloseTo(30, 6);
  });

  it("is the middle of the poster, top to bottom, for a narrower lane", () => {
    const crop = cropOf(0.5);
    expect(crop).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
    // A film rated two has a lane about half as wide as one rated four.
    expect(wholeLane(10, 2)).toBeGreaterThan(18);
  });

  it("is the whole width with top and bottom trimmed for a wider lane, and never more than the poster", () => {
    const crop = cropOf(1.25);
    expect(crop.w).toBe(1);
    expect(crop.h).toBeCloseTo(0.8, 6);
    expect(crop.y).toBeCloseTo(0.1, 6);
    for (const share of [0, 0.01, 0.3, 1, 1.3, 50]) {
      const one = cropOf(share);
      expect(one.x).toBeGreaterThanOrEqual(0);
      expect(one.y).toBeGreaterThanOrEqual(0);
      expect(one.x + one.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(one.y + one.h).toBeLessThanOrEqual(1 + 1e-9);
      expect(one.w).toBeGreaterThan(0);
    }
  });
});

describe("how bright a lane is", () => {
  it("rises with the rating, to full for five stars, and is never dark", () => {
    expect(gainOf(5)).toBeCloseTo(1, 6);
    expect(gainOf(4)).toBeGreaterThan(gainOf(3));
    expect(gainOf(0.5)).toBeGreaterThan(0.2);
    expect(gainOf(null)).toBeGreaterThan(0.2);
  });
});

describe("what a lane with no poster is made from", () => {
  it("is the nearest film that has one, on either side, and itself when it has one", () => {
    expect(nearestWithPoster([false, true, false, false, false, true, false])).toEqual([1, 1, 1, 1, 5, 5, 5]);
  });

  it("is the earlier film when two are as near", () => {
    expect(nearestWithPoster([true, false, true])).toEqual([0, 0, 2]);
  });

  it("is nothing when no film has a poster", () => {
    expect(nearestWithPoster([false, false])).toEqual([null, null]);
    expect(nearestWithPoster([])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { FAVOURITES_MAX } from "@/lib/config";
import {
  addFavourite,
  hasEveryFavourite,
  isFavourite,
  moveFavourite,
  moveFavouriteBy,
  parseFavourites,
  removeFavourite,
  type Favourite,
} from "./model";

const film = (filmId: string, tmdbId?: number): Favourite => ({ filmId, title: filmId, inCatalogue: true, tmdbId });
const orbit = film("orbit");
const motel = film("motel");
const pears = film("pears");
const three = [orbit, motel, pears];
const ids = (favourites: Favourite[]) => favourites.map((favourite) => favourite.filmId);
/** A full row of made-up films. */
const full = Array.from({ length: FAVOURITES_MAX }, (_, at) => film(`film-${at}`));

describe("adding a favourite", () => {
  it("puts the film at the end", () => {
    expect(ids(addFavourite([orbit], motel))).toEqual(["orbit", "motel"]);
  });

  it("works from none, so one favourite is enough", () => {
    expect(addFavourite([], orbit)).toEqual([orbit]);
  });

  it("changes nothing when the film is already a favourite, by our id or by TMDB's", () => {
    expect(addFavourite(three, orbit)).toBe(three);
    const byTmdb = [film("orbit", 603)];
    expect(addFavourite(byTmdb, film("tmdb-603", 603))).toBe(byTmdb);
  });

  it("changes nothing when the row is full", () => {
    expect(hasEveryFavourite(full)).toBe(true);
    expect(hasEveryFavourite(full.slice(1))).toBe(false);
    expect(addFavourite(full, orbit)).toBe(full);
  });
});

describe("removing a favourite", () => {
  it("takes the film out and keeps the order of the rest", () => {
    expect(ids(removeFavourite(three, motel))).toEqual(["orbit", "pears"]);
  });

  it("changes nothing when the film was not a favourite", () => {
    expect(removeFavourite(three, film("elsewhere"))).toBe(three);
  });
});

describe("is this film a favourite", () => {
  it("answers by our id or by TMDB's", () => {
    expect(isFavourite(three, { filmId: "motel" })).toBe(true);
    expect(isFavourite(three, { filmId: "elsewhere" })).toBe(false);
    expect(isFavourite([film("orbit", 603)], { filmId: "tmdb-603", tmdbId: 603 })).toBe(true);
  });
});

describe("moving a favourite", () => {
  it("moves a film to a position and shifts the ones between", () => {
    expect(ids(moveFavourite(three, pears, 0))).toEqual(["pears", "orbit", "motel"]);
    expect(ids(moveFavourite(three, orbit, 2))).toEqual(["motel", "pears", "orbit"]);
  });

  it("takes a position past either end as that end", () => {
    expect(ids(moveFavourite(three, orbit, 99))).toEqual(["motel", "pears", "orbit"]);
    expect(ids(moveFavourite(three, pears, -5))).toEqual(["pears", "orbit", "motel"]);
  });

  it("changes nothing when the film is already there, or is not a favourite", () => {
    expect(moveFavourite(three, motel, 1)).toBe(three);
    expect(moveFavourite(three, film("elsewhere"), 0)).toBe(three);
  });

  it("moves one place earlier or later, and stops at the ends", () => {
    expect(ids(moveFavouriteBy(three, motel, -1))).toEqual(["motel", "orbit", "pears"]);
    expect(ids(moveFavouriteBy(three, motel, 1))).toEqual(["orbit", "pears", "motel"]);
    expect(moveFavouriteBy(three, orbit, -1)).toBe(three);
    expect(moveFavouriteBy(three, pears, 1)).toBe(three);
    expect(moveFavouriteBy(three, film("elsewhere"), 1)).toBe(three);
  });

  it("never changes the favourites it was given", () => {
    const before = [...three];
    moveFavourite(three, pears, 0);
    removeFavourite(three, orbit);
    addFavourite(three, film("new"));
    expect(three).toEqual(before);
  });
});

describe("reading kept favourites back", () => {
  it("reads what was kept, in order", () => {
    expect(parseFavourites(JSON.stringify(three))).toEqual(three.map((one) => ({ filmId: one.filmId, title: one.title, inCatalogue: true })));
  });

  it("reads damaged text, or text that is not a list, as no favourites", () => {
    expect(parseFavourites(null)).toEqual([]);
    expect(parseFavourites("{not json")).toEqual([]);
    expect(parseFavourites('{"filmId":"orbit"}')).toEqual([]);
  });

  it("drops an entry that is not a film, and keeps the rest", () => {
    const kept = [orbit, { filmId: "", title: "No id" }, "motel", null, { ...motel, poster: "https://elsewhere.example/p.jpg" }, pears];
    expect(ids(parseFavourites(JSON.stringify(kept)))).toEqual(["orbit", "pears"]);
  });

  it("keeps a film once, and never more than the row holds", () => {
    expect(ids(parseFavourites(JSON.stringify([orbit, motel, orbit])))).toEqual(["orbit", "motel"]);
    expect(parseFavourites(JSON.stringify([...full, orbit, motel]))).toHaveLength(FAVOURITES_MAX);
  });
});

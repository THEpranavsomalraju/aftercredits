import { describe, expect, it } from "vitest";
import { CARD_MIN_FILMS, HOME_ORDINARY_FROM_FOLLOWS } from "@/lib/config";
import { seenStage, whichHome, type HomeReader } from "./which";

const account = (more: Partial<HomeReader> = {}): HomeReader => ({ database: true, liveSite: true, following: 0, films: 0, ...more });

describe("whichHome", () => {
  it("gives a new account the films to rate", () => {
    expect(whichHome(account())).toEqual({ page: "seen", stage: "starting" });
    expect(whichHome(account({ films: CARD_MIN_FILMS - 1 }))).toEqual({ page: "seen", stage: "starting" });
  });

  it("says the card is printed from the film that makes one, and keeps the page", () => {
    expect(whichHome(account({ films: CARD_MIN_FILMS }))).toEqual({ page: "seen", stage: "printed" });
    // An import brings thousands of films and nobody to read.
    expect(whichHome(account({ films: 4_000 }))).toEqual({ page: "seen", stage: "printed" });
  });

  it("gives the ordinary home from the first follow, whatever they have logged", () => {
    for (const films of [0, CARD_MIN_FILMS - 1, CARD_MIN_FILMS, 4_000]) {
      expect(whichHome(account({ following: HOME_ORDINARY_FROM_FOLLOWS, films }))).toEqual({ page: "ordinary" });
    }
    expect(whichHome(account({ following: 40 }))).toEqual({ page: "ordinary" });
    expect(whichHome(account({ following: HOME_ORDINARY_FROM_FOLLOWS - 1 })).page).toBe("seen");
  });

  it("never gives the made-up feed where there is a database, on the live site or off it", () => {
    for (const liveSite of [true, false]) {
      for (const following of [0, 1, 12]) {
        for (const films of [0, CARD_MIN_FILMS]) {
          expect(whichHome({ database: true, liveSite, following, films }).page).not.toBe("demo");
        }
      }
    }
  });

  it("gives the made-up feed only on a copy with no database that is not the live site", () => {
    expect(whichHome({ database: false, liveSite: false, following: 0, films: 0 })).toEqual({ page: "demo" });
    expect(whichHome({ database: false, liveSite: false, following: 3, films: 20 })).toEqual({ page: "demo" });
    expect(whichHome({ database: false, liveSite: true, following: 0, films: 0 })).toEqual({ page: "ordinary" });
  });
});

describe("seenStage", () => {
  it("turns at CARD_MIN_FILMS", () => {
    expect(seenStage(0)).toBe("starting");
    expect(seenStage(CARD_MIN_FILMS - 1)).toBe("starting");
    expect(seenStage(CARD_MIN_FILMS)).toBe("printed");
  });
});

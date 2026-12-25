import { describe, expect, it } from "vitest";
import { CARD_MIN_FILMS, HOME_FOLLOWS_LAYERS_FROM } from "@/lib/config";
import { seenStage, whichHome, type HomeReader } from "./which";

const account = (more: Partial<HomeReader> = {}): HomeReader => ({ database: true, liveSite: true, following: 0, films: 0, ...more });

describe("whichHome", () => {
  it("gives an account with too few films the films to rate, whoever they follow", () => {
    expect(whichHome(account())).toEqual({ page: "seen", stage: "starting", follows: false });
    expect(whichHome(account({ films: CARD_MIN_FILMS - 1 }))).toEqual({ page: "seen", stage: "starting", follows: false });
    expect(whichHome(account({ films: CARD_MIN_FILMS - 1, following: HOME_FOLLOWS_LAYERS_FROM }))).toEqual({ page: "seen", stage: "starting", follows: true });
    expect(whichHome(account({ following: 40 }))).toEqual({ page: "seen", stage: "starting", follows: true });
  });

  it("gives their own page from CARD_MIN_FILMS films, picked or imported, without waiting for a follow", () => {
    expect(whichHome(account({ films: CARD_MIN_FILMS }))).toEqual({ page: "personal", follows: false });
    // An import brings thousands of films and nobody to read.
    expect(whichHome(account({ films: 4_000 }))).toEqual({ page: "personal", follows: false });
  });

  it("keeps the same page after a follow, and says the person follows someone", () => {
    for (const films of [CARD_MIN_FILMS, 4_000]) {
      expect(whichHome(account({ following: HOME_FOLLOWS_LAYERS_FROM, films }))).toEqual({ page: "personal", follows: true });
    }
    expect(whichHome(account({ following: HOME_FOLLOWS_LAYERS_FROM - 1, films: CARD_MIN_FILMS }))).toEqual({ page: "personal", follows: false });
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

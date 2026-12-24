import { describe, expect, it } from "vitest";
import {
  CARD_GLOW_ALPHA_BASE,
  CARD_GLOW_ALPHA_MORE,
  CARD_GLOW_BLUR_BASE,
  CARD_GLOW_BLUR_MORE,
  CARD_GLOW_CORE_ALPHA,
  CARD_GLOW_FIVES_FLOOR,
  CARD_GLOW_FIVES_IN_FULL,
  CARD_GLOW_FLOOR,
  CARD_LARGE_LOG_OVER_FILMS,
  RATING_MAX,
} from "@/lib/config";
import { buildCard } from "./card";
import { fromHex, GREY, SILVER, toHsl } from "./colour";
import { filmsFromLogs } from "./films";
import { coreColour, fivesShare, glowColour, glowFor, glowLines, glowOf } from "./glow";
import { layoutFront, type Measure } from "./layout";
import { madeUpLog } from "./test-log";

const measure: Measure = (text) => text.length * 1.55;
const RATINGS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

function cardOf(count: number, seed = 188) {
  const { logs, films } = madeUpLog(count, { seed });
  const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: "Ines" })!;
  return { card, layout: layoutFront(card, measure) };
}

describe("how much a line glows", () => {
  it("is nothing for a film with no rating, the floor for half a star, and all of it for five", () => {
    expect(glowOf(null)).toBe(0);
    expect(glowOf(0.5)).toBeCloseTo(CARD_GLOW_FLOOR, 10);
    expect(glowOf(RATING_MAX)).toBeCloseTo(1, 10);
  });

  it("rises with every half star, and a five stands clear of a four and a half", () => {
    const glows = RATINGS.map(glowOf);
    for (let n = 1; n < glows.length; n++) expect(glows[n]).toBeGreaterThan(glows[n - 1]);
    expect(glowOf(5) - glowOf(4.5)).toBeGreaterThan(0.12);
    // A low rating still shows under the light.
    expect(glowFor(1, 1)!.alpha).toBeGreaterThan(0.06);
  });

  it("turns the rating into how strong the glow is and how far it spreads", () => {
    for (const rating of RATINGS.slice(0, -1)) {
      const g = glowOf(rating);
      expect(glowFor(rating, 3)).toEqual({ alpha: CARD_GLOW_ALPHA_BASE + CARD_GLOW_ALPHA_MORE * g * g, blur: CARD_GLOW_BLUR_BASE + CARD_GLOW_BLUR_MORE * g, core: null });
    }
    expect(glowFor(null, 3)).toBeNull();
  });

  it("gives a five the strongest glow, the widest, and a core no other rating has", () => {
    const five = glowFor(5, 1)!;
    expect(five.alpha).toBeCloseTo(CARD_GLOW_ALPHA_BASE + CARD_GLOW_ALPHA_MORE, 10);
    expect(five.blur).toBeCloseTo(CARD_GLOW_BLUR_BASE + CARD_GLOW_BLUR_MORE, 10);
    expect(five.core).toEqual({ alpha: CARD_GLOW_CORE_ALPHA, blur: expect.any(Number) });
    for (const rating of RATINGS.slice(0, -1)) {
      expect(glowFor(rating, 1)!.alpha).toBeLessThan(five.alpha);
      expect(glowFor(rating, 1)!.blur).toBeLessThan(five.blur);
    }
  });

  it("lets each five glow less when there are many, down to a floor, and leaves the other ratings alone", () => {
    expect(fivesShare(1)).toBe(1);
    expect(fivesShare(CARD_GLOW_FIVES_IN_FULL)).toBe(1);
    expect(fivesShare(CARD_GLOW_FIVES_IN_FULL + 1)).toBeLessThan(1);
    expect(fivesShare(1000)).toBe(CARD_GLOW_FIVES_FLOOR);
    expect(glowFor(5, 40)!.alpha).toBeCloseTo(glowFor(5, 1)!.alpha * CARD_GLOW_FIVES_FLOOR, 10);
    expect(glowFor(5, 40)!.core!.alpha).toBeCloseTo(CARD_GLOW_CORE_ALPHA * CARD_GLOW_FIVES_FLOOR, 10);
    expect(glowFor(4, 40)).toEqual(glowFor(4, 1));
    // Even among many, a five still throws more light than a four and a half: it has its core as well.
    const five = glowFor(5, 1000)!;
    expect(five.alpha + five.core!.alpha).toBeGreaterThan(glowFor(4.5, 1000)!.alpha);
  });
});

describe("the colour of the light a line throws", () => {
  it("keeps the line's own hue, so two fives are two films", () => {
    const [red, blue] = ["#c0503a", "#3a6ec0"];
    expect(glowColour(red)).not.toBe(glowColour(blue));
    for (const colour of [red, blue, "#5a9a4e"]) {
      const [hue] = toHsl(fromHex(colour));
      const [glowHue, saturation, lightness] = toHsl(fromHex(glowColour(colour)));
      expect(Math.abs(glowHue - hue)).toBeLessThan(3);
      expect(saturation).toBeGreaterThan(toHsl(fromHex(colour))[1]);
      expect(lightness).toBeCloseTo(0.62, 1);
    }
  });

  it("is a warm silver for black and white, and plain grey for a poster with no colour", () => {
    const [hue, saturation] = toHsl(fromHex(glowColour(SILVER)));
    expect(hue).toBeGreaterThan(25);
    expect(hue).toBeLessThan(55);
    expect(saturation).toBeLessThan(0.2);
    expect(glowColour(GREY)).toBe(GREY);
  });

  it("has a paler core in the same hue", () => {
    const [hue] = toHsl(fromHex("#c0503a"));
    const [coreHue, , lightness] = toHsl(fromHex(coreColour("#c0503a")));
    expect(Math.abs(coreHue - hue)).toBeLessThan(4);
    expect(lightness).toBeGreaterThan(0.75);
  });
});

describe("which lines glow", () => {
  it("under the light: every rated line, each where it stands, and no unrated one", () => {
    const { card, layout } = cardOf(60);
    const lines = glowLines(card, layout, "light");
    const rated = card.films.filter((film) => film.rating !== null).length;
    expect(lines).toHaveLength(rated);
    expect(rated).toBeLessThan(card.films.length);
    for (const line of lines) {
      expect(card.films[line.film].rating).not.toBeNull();
      expect(line.x).toBe(layout.boxes[line.film].x);
      expect(line.w).toBe(layout.boxes[line.film].w);
      expect(line.colour).toBe(glowColour(card.films[line.film].colour));
    }
  });

  it("in the saved picture: the five-star lines alone, at full strength, with the scaling for many fives", () => {
    const { card, layout } = cardOf(60);
    const fives = card.films.filter((film) => film.rating === RATING_MAX).length;
    const lines = glowLines(card, layout, "picture");
    expect(fives).toBeGreaterThan(CARD_GLOW_FIVES_IN_FULL);
    expect(lines).toHaveLength(fives);
    for (const line of lines) {
      expect(card.films[line.film].rating).toBe(RATING_MAX);
      expect(line.glow).toEqual(glowFor(RATING_MAX, fives));
      expect(line.glow.alpha).toBeCloseTo((CARD_GLOW_ALPHA_BASE + CARD_GLOW_ALPHA_MORE) * fivesShare(fives), 10);
      expect(line.colour).toBe(glowColour(card.films[line.film].colour));
    }
    // The same lines glow just as they do under the light: the picture only leaves the others out.
    const underLight = glowLines(card, layout, "light").filter((line) => card.films[line.film].rating === RATING_MAX);
    expect(lines).toEqual(underLight);
  });

  it("a picture of a log with a few fives lets each glow in full", () => {
    const { logs, films } = madeUpLog(30, { seed: 5 });
    let kept = 0;
    for (const log of logs) if (log.rating === RATING_MAX && ++kept > 2) log.rating = 4;
    const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName: null })!;
    const lines = glowLines(card, layoutFront(card, measure), "picture");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(CARD_GLOW_FIVES_IN_FULL);
    for (const line of lines) expect(line.glow).toEqual(glowFor(RATING_MAX, 1));
  });

  it("in a large log, only the bright lines standing over the ground", () => {
    const { card, layout } = cardOf(CARD_LARGE_LOG_OVER_FILMS + 400);
    expect(layout.large).toBe(true);
    const lines = glowLines(card, layout, "light");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(layout.bright.length);
    for (const line of lines) expect(layout.bright.some((one) => one.film === line.film)).toBe(true);
  });
});

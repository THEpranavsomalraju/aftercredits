import {
  CARD_GLOW_ALPHA_BASE,
  CARD_GLOW_ALPHA_MORE,
  CARD_GLOW_BLUR_BASE,
  CARD_GLOW_BLUR_MORE,
  CARD_GLOW_CORE_ALPHA,
  CARD_GLOW_CORE_BLUR,
  CARD_GLOW_CURVE,
  CARD_GLOW_FIVES_FLOOR,
  CARD_GLOW_FIVES_IN_FULL,
  CARD_GLOW_FLOOR,
  RATING_MAX,
  RATING_MIN,
} from "@/lib/config";
import type { Card } from "./card";
import { fromHex, fromHsl, GREY, SILVER, toHex, toHsl } from "./colour";
import type { Layout } from "./layout";

// Halation: the light a line throws onto the black beside it. On the card it shows only where the person's light
// is, and at rest no line glows. Plain functions of the card. The numbers are in lib/config.ts.

/** How much a line glows for its rating: 0 for a film with no rating, the floor for half a star, 1 for five stars. */
export function glowOf(rating: number | null): number {
  if (rating === null) return 0;
  const share = Math.min(1, Math.max(0, (rating - RATING_MIN) / (RATING_MAX - RATING_MIN)));
  return CARD_GLOW_FLOOR + (1 - CARD_GLOW_FLOOR) * Math.pow(share, CARD_GLOW_CURVE);
}

/**
 * The colour of the light a line throws: its own colour made luminous, so two fives are still two films.
 * Black and white throws a warm silver, and a poster with no colour a plain grey.
 */
export function glowColour(colour: string): string {
  if (colour === SILVER) return toHex(fromHsl(40, 0.12, 0.6));
  if (colour === GREY) return GREY;
  const [hue, saturation] = toHsl(fromHex(colour));
  return toHex(fromHsl(hue, Math.min(0.96, saturation * 1.5 + 0.22), 0.62));
}

/** The pale core of a five's glow: a lighter step of the same colour. */
export function coreColour(colour: string): string {
  if (colour === SILVER || colour === GREY) return toHex(fromHsl(40, 0.1, 0.92));
  const [hue, saturation] = toHsl(fromHex(colour));
  return toHex(fromHsl(hue, Math.min(0.92, saturation + 0.14), 0.82));
}

/** How one line's glow is drawn. `blur` and `core.blur` are shares of the strip's height. */
export type Glow = { alpha: number; blur: number; core: { alpha: number; blur: number } | null };

/** With many fives side by side each one glows less, so they do not add up to a flood. */
export function fivesShare(fives: number): number {
  return Math.max(CARD_GLOW_FIVES_FLOOR, Math.min(1, CARD_GLOW_FIVES_IN_FULL / Math.max(1, fives)));
}

/** The glow of a line with this rating, on a card with this many five-star lines. Null when it throws none. */
export function glowFor(rating: number | null, fives: number): Glow | null {
  const g = glowOf(rating);
  if (g === 0) return null;
  const five = rating === RATING_MAX;
  const share = five ? fivesShare(fives) : 1;
  return {
    alpha: Math.min(1, (CARD_GLOW_ALPHA_BASE + CARD_GLOW_ALPHA_MORE * g * g) * share),
    blur: CARD_GLOW_BLUR_BASE + CARD_GLOW_BLUR_MORE * g,
    core: five ? { alpha: Math.min(1, CARD_GLOW_CORE_ALPHA * share), blur: CARD_GLOW_CORE_BLUR } : null,
  };
}

/** One line that glows: where it stands, in hundredths of the card's width, and how its glow is drawn. */
export type GlowLine = { film: number; x: number; w: number; colour: string; core: string; glow: Glow };

/**
 * The lines that glow. "light" is the card under the person's light: every rated line a reader can see. "picture"
 * is the saved picture, which has no light: only its five-star lines glow, and the rest are as they are at rest.
 * In a large log only the bright lines standing over the ground count, because the ground is too fine to see.
 */
export function glowLines(card: Card, layout: Layout, where: "light" | "picture"): GlowLine[] {
  const seen = layout.large
    ? layout.bright.map((one) => ({ film: one.film, x: one.centre - one.width / 2, w: one.width }))
    : layout.boxes.map((box, film) => ({ film, x: box.x, w: box.w }));
  const fives = seen.filter((line) => card.films[line.film].rating === RATING_MAX).length;
  return seen.flatMap((line) => {
    const { rating, colour } = card.films[line.film];
    if (where === "picture" && rating !== RATING_MAX) return [];
    const glow = glowFor(rating, fives);
    return glow ? [{ ...line, colour: glowColour(colour), core: coreColour(colour), glow }] : [];
  });
}

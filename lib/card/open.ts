import {
  CARD_OPEN_GAP_PX,
  CARD_OPEN_PHONE_GAP_PX,
  CARD_OPEN_PHONE_SLOT_PX,
  CARD_OPEN_PHONE_UNDER_PX,
  CARD_OPEN_SLOT_MAX_PX,
  CARD_OPEN_SLOT_MIN_PX,
  CARD_OPEN_SLOT_SHARE,
  CARD_SMALL_TEXT_MIN_PX,
  CARD_TITLE_MIN_CONTRAST,
} from "@/lib/config";
import type { Card } from "./card";
import { contrast, fromHex, type Triple } from "./colour";
import { lightOf, type Layout } from "./layout";
import { decadeOf, figure } from "./words";

// A decade opened to fill the strip: every film is a line of one width with one gap, its title along it on one
// line and its rating as a figure at its foot, the same whether the decade holds three films or thirty. Only how
// brightly a line is lit tells its rating. A plain function of the card and its layout. Sizes are in hundredths
// of the card's width.

/** No line is lit more faintly than this, so none is too dark for its title. */
const FLOOR = 0.34;
/** The open strip: it takes the room above the strip as well. */
const TOP = 13;
const LEFT = 5;
const WIDTH = 90;
/** Between two decades opened together, the gap is wider by this share of a line's width. */
const BETWEEN = 0.45;

/** The sizes of an opened decade on a card of one width. */
export type OpenMetrics = {
  /** How wide every line is, and the gap between two lines. */
  slot: number;
  gap: number;
  /** The wider gap between two decades that open together. */
  between: number;
};

/** The card's small type on a card this many pixels wide, in hundredths of its width: 3.1, or more on a narrow card so it is never under the least size. */
export function smallType(cardWidth: number): number {
  return Math.max(3.1, (100 * CARD_SMALL_TEXT_MIN_PX) / Math.max(cardWidth, 1));
}

/** How wide the lines of an opened decade are, and the gaps between them, on a card this many pixels wide. */
export function openMetrics(cardWidth: number): OpenMetrics {
  const strip = (cardWidth * WIDTH) / 100;
  const phone = strip < CARD_OPEN_PHONE_UNDER_PX;
  const slot = phone ? CARD_OPEN_PHONE_SLOT_PX : Math.min(CARD_OPEN_SLOT_MAX_PX, Math.max(CARD_OPEN_SLOT_MIN_PX, Math.round(strip * CARD_OPEN_SLOT_SHARE)));
  const gap = phone ? CARD_OPEN_PHONE_GAP_PX : CARD_OPEN_GAP_PX;
  const inCard = (pixels: number) => (100 * pixels) / Math.max(cardWidth, 1);
  return { slot: inCard(slot), gap: inCard(gap), between: inCard(gap + slot * BETWEEN) };
}

/** The two inks a title can be set in, and the black a line is lit over. Keep them the same as --print-ink-dark, --print-ink-light and --print-black in app/globals.css. */
const INK_DARK = "#0b0a09";
const INK_LIGHT = "#f6efdf";
const GROUND = "#040404";

export type OpenLine = {
  /** The film's place in card.films, and among the lines of this decade. */
  film: number;
  n: number;
  /** Which year mark, or decade mark, the line stands under. */
  jump: number;
  /** Where the line starts. Every line is `slot` wide. */
  left: number;
  /** True for the first line of the next decade, when several open together. It stands after the wider gap. */
  first: boolean;
  /** How strongly the line is lit, from 0 to 1, and whether its title is in the dark ink or the light one. */
  light: number;
  ink: "dark" | "light";
  /** The contrast of the title on the line. */
  contrast: number;
  /** The rating as a figure at the foot of the line: "4½", or a dash for a film with none. */
  figure: string;
};

export type OpenDecade = {
  lines: OpenLine[];
  /** How wide every line is, the gap between two, and the wider gap between two decades. */
  slot: number;
  gap: number;
  between: number;
  /** The years inside a decade, or the decades inside a group: each can be jumped to. */
  jumps: { mark: string; left: number }[];
  /** How wide all the lines are together. Wider than `box.w` means the strip scrolls. */
  width: number;
  /** Where the open strip sits on the card. */
  box: { x: number; y: number; w: number; h: number };
};

/**
 * How strongly a line is lit when its decade is open, and the ink its title is set in.
 * Never so dark or so middling that the title fails to read.
 */
export function openInk(colour: string, rating: number | null): Pick<OpenLine, "light" | "ink" | "contrast"> {
  const line = fromHex(colour);
  const ground = fromHex(GROUND);
  let light = Math.max(lightOf(rating), FLOOR);
  for (;;) {
    const mixed = line.map((part, k) => part * light + ground[k] * (1 - light)) as Triple;
    const dark = contrast(mixed, fromHex(INK_DARK));
    const pale = contrast(mixed, fromHex(INK_LIGHT));
    if (Math.max(dark, pale) >= CARD_TITLE_MIN_CONTRAST || light <= 0.05) return { light, ink: dark >= pale ? "dark" : "light", contrast: Math.max(dark, pale) };
    // A middling line is dimmed a little until light ink reads on it.
    light -= 0.02;
  }
}

/** Where the open strip sits, given where the strip of all years sits. */
export function openBox(frame: Layout["frame"]): OpenDecade["box"] {
  const y = Math.min(TOP, frame.y);
  return { x: LEFT, y, w: WIDTH, h: frame.y + frame.h - y };
}

/**
 * The lines of one unit of the layout: one decade, or a group of narrow ones. Decades that open together stay
 * apart, each its own block after a wider gap.
 */
export function openDecade(card: Card, layout: Layout, unit: number, metrics: OpenMetrics): OpenDecade {
  const films = card.films.map((film, index) => ({ film, index })).filter(({ index }) => layout.boxes[index].unit === unit);
  const grouped = new Set(films.map(({ film }) => decadeOf(film.year))).size > 1;
  const markOf = (year: number) => (grouped ? `${decadeOf(year)}s` : String(year));
  const { slot, gap, between } = metrics;

  let left = 0;
  let last: string | null = null;
  let decade: number | null = null;
  const jumps: OpenDecade["jumps"] = [];
  const lines = films.map(({ film, index }, n): OpenLine => {
    const mark = markOf(film.year);
    const first = decade !== null && decadeOf(film.year) !== decade;
    if (first) left += between - gap;
    if (mark !== last) jumps.push({ mark, left });
    last = mark;
    decade = decadeOf(film.year);
    const line = { film: index, n, jump: jumps.length - 1, left, first, ...openInk(film.colour, film.rating), figure: film.rating === null ? "–" : figure(film.rating) };
    left += slot + gap;
    return line;
  });
  return { lines, slot, gap, between, jumps, width: left - gap, box: openBox(layout.frame) };
}

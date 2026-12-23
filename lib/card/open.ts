import { CARD_TITLE_MIN_CONTRAST, RATING_MAX, RATING_MIN } from "@/lib/config";
import type { Card } from "./card";
import { contrast, fromHex, type Triple } from "./colour";
import { lightOf, type Layout } from "./layout";
import { decadeOf } from "./words";

// A decade opened to fill the strip: each film is a line wide enough to carry its title, with its stars at
// its foot. A plain function of the card and its layout. Sizes are in hundredths of the card's width.

/** The narrowest line holds a title in 11px type on a phone. Five stars is about 2.3 times that. */
const MIN_WIDTH = 4.2;
const MORE_WIDTH = 5.5;
export const OPEN_GAP = 0.5;
/** The wider gap where the year changes, or the decade in a group of decades. */
const BREAK = 1.8;
/** From this width a title may run to two lines. */
const TWO_LINES = 7.8;
/** How tall one star is at the foot of a line. */
const STAR = 3;
/** No line is lit more faintly than this, so none is too dark for its title. */
const FLOOR = 0.34;
/** The open strip: it takes the room above the strip as well. */
const TOP = 13;
const LEFT = 5;
const WIDTH = 90;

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
  /** Where the line starts, and how wide it is. */
  left: number;
  w: number;
  /** True for the first line after a wider gap. */
  first: boolean;
  /** How strongly the line is lit, from 0 to 1, and whether its title is in the dark ink or the light one. */
  light: number;
  ink: "dark" | "light";
  /** The contrast of the title on the line. */
  contrast: number;
  /** True when the title may run to two lines. */
  two: boolean;
  /** The room kept at the foot of the line for its stars. */
  foot: number;
};

export type OpenDecade = {
  lines: OpenLine[];
  /** The years inside a decade, or the decades inside a group: each can be jumped to. */
  jumps: { mark: string; left: number }[];
  /** How wide all the lines are together. Wider than `box.w` means the strip scrolls. */
  width: number;
  /** Where the open strip sits on the card. */
  box: { x: number; y: number; w: number; h: number };
};

/** How wide a line is when its decade is open. */
export function openWidth(rating: number | null): number {
  return MIN_WIDTH + (rating === null ? 0 : MORE_WIDTH * Math.pow((rating - RATING_MIN) / (RATING_MAX - RATING_MIN), 1.2));
}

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

/** The lines of one unit of the layout: one decade, or a group of narrow ones. */
export function openDecade(card: Card, layout: Layout, unit: number): OpenDecade {
  const films = card.films.map((film, index) => ({ film, index })).filter(({ index }) => layout.boxes[index].unit === unit);
  const grouped = new Set(films.map(({ film }) => decadeOf(film.year))).size > 1;
  const markOf = (year: number) => (grouped ? `${decadeOf(year)}s` : String(year));

  let left = 0;
  let last: string | null = null;
  const jumps: OpenDecade["jumps"] = [];
  const lines = films.map(({ film, index }, n): OpenLine => {
    const mark = markOf(film.year);
    const first = mark !== last && last !== null;
    if (first) left += BREAK;
    if (mark !== last) jumps.push({ mark, left });
    last = mark;
    const w = openWidth(film.rating);
    const line = {
      film: index,
      n,
      jump: jumps.length - 1,
      left,
      w,
      first,
      ...openInk(film.colour, film.rating),
      two: w >= TWO_LINES,
      foot: film.rating === null ? 1 : 1 + Math.ceil(film.rating) * STAR + 0.8,
    };
    left += w + OPEN_GAP;
    return line;
  });
  return { lines, jumps, width: left - OPEN_GAP, box: openBox(layout.frame) };
}

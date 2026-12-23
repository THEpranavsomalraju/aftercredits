import { CARD_CAPTIONS_MAX, CARD_FRAME_RATIO, CARD_LARGE_LOG_OVER_FILMS, RATING_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { Card, CaptionOffer } from "./card";
import { capital, decadeOf } from "./words";

// Where everything on the front of the card goes. One layout, in hundredths of the card's width, feeds the
// card on the page and the picture a person can save. A plain function of the card and of how wide text is.
//
// These are the sizes of the approved design. They are measurements of the drawing, not product numbers.

/** The print zone is 54% of a card five wide and seven tall. */
export const ZONE_HEIGHT = 75.6;
const ROW = 4.2;
const CAPTION_ROWS = 2;
const CAPTION_ROWS_MOST = 3;
const DECADES_HEIGHT = 9.8;
const READOUT_HEIGHT = 4.6;
const FRAME_MAX_WIDTH = 90;
/** The dark gap between decades, the same whatever the years between. */
const DECADE_GAP = 1;
/** Bright lines stand at least this far apart, so each can be counted, with this much black kept clear on each side. */
const BRIGHT_SPACING = 2.1;
export const BRIGHT_CLEAR = 0.24;

/** How wide a line is for its rating, before the strip is scaled to fit. A five is about four times a half star. */
export function weightOf(rating: number | null): number {
  return rating === null ? 0.45 : 0.35 + 1.65 * Math.pow(rating / RATING_MAX, 1.5);
}

/** How bright a line is for its rating, from 0 to 1. */
export function lightOf(rating: number | null): number {
  return rating === null ? 0.1 : 0.1 + 0.9 * Math.pow(rating / RATING_MAX, 2.4);
}

/** How wide a text is in the card's small type, in hundredths of the card's width. The browser measures it. */
export type Measure = (text: string) => number;

export type Box = { x: number; w: number; unit: number };
export type Bright = { film: number; centre: number; width: number };
export type Rule = { x: number; top: number; h: number };
export type Label = { x: number; top: number; text: string; anchor: "left" | "right"; dim: boolean; unit?: number };
/** What opens when a decade is picked: one named decade, or a few narrow ones named together. */
export type Unit = { name: string; count: number };

export type Layout = {
  /** The strip itself. */
  frame: { x: number; y: number; w: number; h: number };
  /** One box a film, in the order of card.films. */
  boxes: Box[];
  /** True for a large log: every film is a faint ground, and `bright` stand over it. */
  large: boolean;
  bright: Bright[];
  /** The thin lines and the words over the print: captions above the strip, decades under it. */
  rules: Rule[];
  labels: Label[];
  units: Unit[];
  /** Where the line that names the film pointed at sits. */
  readoutTop: number;
  /** How many captions found a seat. */
  seated: number;
};

type Pick = CaptionOffer & { rule: number };

/** One film a rule, in rule order, never the same film twice. skip[r] passes over that many of rule r's films. */
function picksFor(rules: CaptionOffer[][], skip: number[]): Pick[] {
  const picks: Pick[] = [];
  rules.forEach((offers, rule) => {
    const free = offers.filter((offer) => !picks.some((pick) => pick.film === offer.film));
    if (free[skip[rule]] && picks.length < CARD_CAPTIONS_MAX) picks.push({ ...free[skip[rule]], rule });
  });
  return picks;
}

/** Lays the front out. When a rule's film cannot be seated as a caption, that rule's next film is tried. */
export function layoutFront(card: Card, measure: Measure): Layout {
  const rules = card.captions;
  let skip = rules.map(() => 0);
  let best = layoutWith(card, measure, picksFor(rules, skip));
  rules.forEach((offers, rule) => {
    if (best.seatedRules.includes(rule) || !best.picks.some((pick) => pick.rule === rule)) return;
    for (let next = 1; next < offers.length; next++) {
      const trySkip = skip.map((n, r) => (r === rule ? next : n));
      const picks = picksFor(rules, trySkip);
      if (!picks.some((pick) => pick.rule === rule)) break;
      const trial = layoutWith(card, measure, picks);
      if (trial.seated > best.seated) {
        best = trial;
        skip = trySkip;
        break;
      }
    }
  });
  return best;
}

type Seat = { row: number; anchor: "left" | "right" };
type Seated = Seat & { x: number; text: string; rule: number; width: number; span: [number, number]; top: number };

/** Two rows of captions as a rule. If a caption cannot be seated, a third row is tried, at the cost of a slightly smaller strip. */
function layoutWith(card: Card, measure: Measure, picks: Pick[], rows = CAPTION_ROWS): Layout & { picks: Pick[]; seatedRules: number[] } {
  const { films } = card;
  const captionsHeight = rows * ROW + 1;
  const under = DECADES_HEIGHT + READOUT_HEIGHT;
  const room = ZONE_HEIGHT - 3 - captionsHeight - under;
  const w = Math.min(FRAME_MAX_WIDTH, room * CARD_FRAME_RATIO);
  const h = w / CARD_FRAME_RATIO;
  const top = (ZONE_HEIGHT - (captionsHeight + h + under)) / 2;
  const frame = { x: (100 - w) / 2, y: top + captionsHeight, w, h };

  // Lines in order of release, with a fixed dark gap wherever the decade changes.
  type Block = { decade: number; x: number; end: number; unit: number };
  const blocks: Block[] = [];
  let total = 0;
  for (const film of films) {
    if (blocks.length === 0 || blocks[blocks.length - 1].decade !== decadeOf(film.year)) blocks.push({ decade: decadeOf(film.year), x: 0, end: 0, unit: 0 });
    total += weightOf(film.rating);
  }
  const scale = (w - DECADE_GAP * (blocks.length - 1)) / total;
  let x = frame.x;
  let at = -1;
  const blockOf: number[] = [];
  const boxes: Box[] = films.map((film) => {
    if (at < 0 || blocks[at].decade !== decadeOf(film.year)) {
      if (at >= 0) x += DECADE_GAP;
      at++;
      blocks[at].x = x;
    }
    const box = { x, w: weightOf(film.rating) * scale, unit: 0 };
    x += box.w;
    blocks[at].end = x;
    blockOf.push(at);
    return box;
  });

  // More films than can each be a line a reader can see: all of them become a faint ground,
  // and the highest rated stand over it as bright lines spaced far enough apart to count.
  const large = films.length > CARD_LARGE_LOG_OVER_FILMS;
  const bright: Bright[] = [];
  if (large) {
    const picked = picks.map((pick) => pick.film);
    const topRating = Math.max(...films.map((film) => film.rating ?? 0));
    const rest = films
      .map((film, index) => ({ film, index }))
      .filter(({ film, index }) => film.rating === topRating && !picked.includes(index))
      .sort((a, b) => b.film.views - a.film.views || a.index - b.index)
      .map(({ index }) => index);
    for (const index of [...picked, ...rest]) {
      const box = boxes[index];
      const block = blocks[blockOf[index]];
      const width = 0.5 + 0.5 * Math.pow((films[index].rating ?? 0) / RATING_MAX, 1.5);
      const half = width / 2 + BRIGHT_CLEAR;
      const centre = block.end - block.x > 2 * half ? Math.min(Math.max(box.x + box.w / 2, block.x + half), block.end - half) : (block.x + block.end) / 2;
      const isPick = picked.includes(index);
      if (bright.some((other) => Math.abs(other.centre - centre) < (isPick ? width + 2 * BRIGHT_CLEAR : BRIGHT_SPACING))) continue;
      bright.push({ film: index, centre, width });
    }
  }
  const centreOf = (index: number): number | null => {
    const standing = bright.find((one) => one.film === index);
    if (standing) return standing.centre;
    return large ? null : boxes[index].x + boxes[index].w / 2;
  };

  // Captions stand above the strip, each on a thin line down to its film.
  // Every way of seating them is tried, and the one that seats the most wins, earlier rules first.
  const wanted = picks.flatMap((pick) => {
    const centre = centreOf(pick.film);
    return centre === null ? [] : [{ x: centre, text: pick.text, rule: pick.rule, width: measure(pick.text) + 1.2 }];
  });
  const seats: (Seat | null)[] = [null];
  for (let row = 0; row < rows; row++) for (const anchor of ["left", "right"] as const) seats.push({ row, anchor });
  const seatedAt = (caption: (typeof wanted)[number], seat: Seat): Seated => {
    const span: [number, number] = seat.anchor === "left" ? [caption.x, caption.x + caption.width] : [caption.x - caption.width, caption.x];
    return { ...caption, ...seat, span, top: frame.y - 1 - (seat.row + 1) * ROW };
  };
  const clash = (a: Seated, b: Seated) => {
    if (a.row === b.row) return !(a.span[1] + 1.2 <= b.span[0] || b.span[1] + 1.2 <= a.span[0]);
    const [low, high] = a.row < b.row ? [a, b] : [b, a];
    // The higher caption's line would run through the lower one.
    return high.x > low.span[0] - 0.6 && high.x < low.span[1] + 0.6;
  };
  let captions: Seated[] = [];
  let bestScore = -1;
  const seat = (index: number, chosen: Seated[], score: number) => {
    if (index === wanted.length) {
      if (score > bestScore) {
        bestScore = score;
        captions = chosen;
      }
      return;
    }
    for (const option of seats) {
      if (!option) {
        seat(index + 1, chosen, score);
        continue;
      }
      const caption = seatedAt(wanted[index], option);
      if (caption.span[0] < 2.5 || caption.span[1] > 97.5 || chosen.some((other) => clash(caption, other))) continue;
      seat(index + 1, [...chosen, caption], score + 100 + (wanted.length - index) * 4 - option.row - (option.anchor === "right" ? 0.5 : 0));
    }
  };
  seat(0, [], 0);
  if (captions.length < wanted.length && rows < CAPTION_ROWS_MOST) {
    const roomier = layoutWith(card, measure, picks, rows + 1);
    if (roomier.seated > captions.length) return roomier;
  }

  const rules: Rule[] = [];
  const labels: Label[] = [];
  for (const caption of captions) {
    rules.push({ x: caption.x, top: caption.top, h: frame.y - caption.top });
    labels.push({ x: caption.anchor === "left" ? caption.x + 1.2 : caption.x - 1.2, top: caption.top, text: caption.text, anchor: caption.anchor, dim: false });
  }

  // Decades along the bottom edge. A decade is named under itself when the name fits.
  // Those too narrow are named together on a second line, and only left as bare ticks when that cannot fit either.
  const base = frame.y + frame.h;
  const units: Unit[] = [];
  const runs: Block[][] = [];
  let run: Block[] = [];
  for (const block of blocks) {
    const text = `${block.decade}s`;
    if (block.end - block.x + DECADE_GAP >= measure(text) + 1.5) {
      if (run.length > 0) {
        runs.push(run);
        run = [];
      }
      rules.push({ x: block.x, top: base, h: 4.6 });
      labels.push({ x: block.x + 1, top: base + 1.6, text, anchor: "left", dim: true, unit: units.length });
      block.unit = units.length;
      units.push({ name: `The ${text}`, count: 0 });
    } else run.push(block);
  }
  if (run.length > 0) runs.push(run);
  let lastRight = -Infinity;
  for (const group of runs) {
    const first = group[0];
    const last = group[group.length - 1];
    const unbroken = group.every((block, k) => k === 0 || block.decade === group[k - 1].decade + 10);
    const text =
      group.length === 1 ? `${first.decade}s` : unbroken ? `${first.decade}s to ${last.decade}s` : group.map((block) => `${block.decade}s`).join(", ");
    const width = measure(text) + 1;
    const anchor = first.x + 1 + width > 97.5 ? "right" : "left";
    const span = anchor === "left" ? [first.x, first.x + 1 + width] : [last.end - 1 - width, last.end];
    const fits = span[0] >= 2.5 && span[0] >= lastRight + 1.5;
    for (const block of group) {
      rules.push({ x: block.x, top: base, h: 1.4 });
      block.unit = units.length;
    }
    units.push({ name: group.length === 1 ? `The ${text}` : capital(text), count: 0 });
    if (!fits) continue;
    lastRight = span[1];
    const lineX = anchor === "left" ? first.x : last.end;
    rules.push({ x: lineX, top: base, h: 4.6 + ROW });
    labels.push({ x: anchor === "left" ? lineX + 1 : lineX - 1, top: base + 1.6 + ROW, text, anchor, dim: true, unit: units.length - 1 });
  }
  boxes.forEach((box, index) => {
    box.unit = blocks[blockOf[index]].unit;
    units[box.unit].count++;
  });

  return {
    frame,
    boxes,
    large,
    bright,
    rules,
    labels,
    units,
    readoutTop: base + DECADES_HEIGHT,
    seated: captions.length,
    picks,
    seatedRules: captions.map((caption) => caption.rule),
  };
}

/** The film a point across the strip is on, by its place in card.films: a bright line if the point is on one, otherwise the nearest film. */
export function filmAt(layout: Layout, x: number): number {
  const standing = layout.bright.find((one) => Math.abs(one.centre - x) <= one.width / 2 + BRIGHT_CLEAR);
  if (standing) return standing.film;
  // The boxes are in order from left to right, so the nearest is found by halving.
  const { boxes } = layout;
  let low = 0;
  let high = boxes.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (boxes[middle].x + boxes[middle].w < x) low = middle + 1;
    else high = middle;
  }
  const centre = (index: number) => boxes[index].x + boxes[index].w / 2;
  return low > 0 && Math.abs(centre(low - 1) - x) < Math.abs(centre(low) - x) ? low - 1 : low;
}

/** The key on the back: how to read the strip. */
export function keyLines(card: Card, layout: Layout): string[] {
  return [
    "Each band of light is one film, oldest on the left. A dark gap parts one decade from the next.",
    "The higher the rating, the wider and brighter the band.",
    ...(layout.large
      ? [
          `Bright bands: ${formatCount(layout.bright.length)} of the highest rated and the films named, set apart. The other ${formatCount(card.films.length - layout.bright.length)} sit faint behind them.`,
        ]
      : []),
    `A line’s colour is its film’s poster colour. Silver is black and white.${card.swatches.length > 1 ? ` The squares by the name are the ${card.swatches.length === 2 ? "two" : "three"} that come up most.` : ""}`,
    ...(card.unread > 0 ? [`Grey is a poster with no colour, or one not read yet: ${formatCount(card.unread)} to go.`] : []),
  ];
}

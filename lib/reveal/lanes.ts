import { weightOf } from "@/lib/card/layout";
import { decadeOf } from "@/lib/card/words";
import {
  RATING_MAX,
  REVEAL_POSTERS_MAX,
  REVEAL_SLIT_ATLAS_WIDTH,
  REVEAL_SLIT_BEAT_NEIGHBOURS,
  REVEAL_SLIT_BEAT_POSTER_WIDTH_MAX,
  REVEAL_SLIT_LANE_POSTER_WIDTH,
  REVEAL_SLIT_POSTER_BYTES_MAX,
} from "@/lib/config";

// The slit-scan's lanes (#311): every film is a lane as wide as its line on the strip, and the lane is the film's
// own poster. These are the plain parts: which posters are asked for and in which order, what happens past the
// budget, where each lane sits in the one picture the graphics card is given, which part of its poster a lane
// shows, and what a lane with no poster is made from. No browser is needed for any of it.

/** What is known of a film before there is a card on the screen. */
export type LaneFilm = { year: number; rating: number | null; views: number };

/** A lane this many times the width of the usual one shows its poster whole. The usual one is a film rated four. */
const WHOLE_AT = 4;
/**
 * How much of the strip the moment the posters are read shows, in the widths `weightOf` gives. About ten films
 * rated four stand side by side on any screen, and this is a little more than that.
 */
const BEAT_WINDOW = 18;
/** The picture of all lanes is this many rows: a poster from top to bottom, then the same poster turned over. */
export const ATLAS_ROWS = 512;
/** A graphics card that cannot hold a picture this wide gets the contact sheet. */
const ATLAS_NARROWEST = 2048;

/** Every film by its place in the card, the best first: highest rated, then most seen, then oldest. */
export function bestFirst(films: LaneFilm[]): number[] {
  return films.map((_, index) => index).sort((a, b) => (films[b].rating ?? 0) - (films[a].rating ?? 0) || films[b].views - films[a].views || a - b);
}

/** The film the slit-scan starts from: the highest rated that has a poster, and otherwise the highest rated. */
export function heroOf(films: LaneFilm[], hasPoster: (film: number) => boolean): number {
  const best = bestFirst(films);
  if (best.length === 0) return 0;
  return best.find((film) => hasPoster(film) && films[film].rating === films[best[0]].rating) ?? best[0];
}

/**
 * The film in the middle of the screen at the moment the posters are read. It is the film the reveal started
 * from when its decade is long enough to fill the screen, moved in from the decade's edge so the dark between two
 * decades stays out of sight. In a decade too short for that, the middle of the longest decade is shown instead.
 * A log short enough to be seen whole needs no choice: the whole strip is shown.
 */
export function focusOf(films: LaneFilm[], hero: number): number {
  if (films.length === 0) return 0;
  type Block = { first: number; last: number; start: number; end: number };
  const blocks: Block[] = [];
  const centre: number[] = [];
  let at = 0;
  films.forEach((film, index) => {
    const last = blocks[blocks.length - 1];
    if (!last || decadeOf(films[last.first].year) !== decadeOf(film.year)) blocks.push({ first: index, last: index, start: at, end: at });
    const block = blocks[blocks.length - 1];
    const width = weightOf(film.rating);
    centre.push(at + width / 2);
    at += width;
    block.last = index;
    block.end = at;
  });
  if (at <= BEAT_WINDOW) return hero;
  const own = blocks.find((block) => hero >= block.first && hero <= block.last)!;
  const longest = blocks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
  const block = own.end - own.start >= BEAT_WINDOW ? own : longest;
  const half = Math.min(BEAT_WINDOW, block.end - block.start) / 2;
  const wanted = block === own ? centre[hero] : (block.start + block.end) / 2;
  const middle = Math.min(block.end - half, Math.max(block.start + half, wanted));
  let nearest = block.first;
  for (let film = block.first; film <= block.last; film++) if (Math.abs(centre[film] - middle) < Math.abs(centre[nearest] - middle)) nearest = film;
  return nearest;
}

/**
 * The films whose posters the slit-scan asks for, the most visible first: the one it starts from, then the films
 * that stand around the middle of the screen when the posters are read, nearest first, then every other film from
 * the best rated down, whose lanes are the widest and brightest. Never more than REVEAL_POSTERS_MAX.
 */
export function posterOrder(films: LaneFilm[], hasPoster: (film: number) => boolean, most = REVEAL_POSTERS_MAX): { film: number; near: boolean }[] {
  if (films.length === 0 || most <= 0) return [];
  const hero = heroOf(films, hasPoster);
  const focus = focusOf(films, hero);
  const order: { film: number; near: boolean }[] = [];
  const taken = new Set<number>();
  const take = (film: number, near: boolean) => {
    if (film < 0 || film >= films.length || taken.has(film) || !hasPoster(film) || order.length >= most) return;
    taken.add(film);
    order.push({ film, near });
  };
  take(hero, true);
  take(focus, true);
  for (let away = 1; away <= REVEAL_SLIT_BEAT_NEIGHBOURS; away++) {
    take(focus - away, true);
    take(focus + away, true);
  }
  for (const film of bestFirst(films)) take(film, false);
  return order;
}

/** The films of a card that carry their poster's address for the reveal: the ones `posterOrder` would ask for. */
export function posterFilms(films: LaneFilm[], hasPoster: (film: number) => boolean): number[] {
  return posterOrder(films, hasPoster).map((one) => one.film);
}

/**
 * How wide a poster is asked for, in TMDB's sizes. A lane is narrow, so the smallest does for most. The films read
 * as posters near the end are asked for at the width they are shown, up to a limit.
 */
export function laneWidthOf(near: boolean, shownPixels: number, sizeFor: (pixels: number) => number): number {
  return near ? sizeFor(Math.min(shownPixels, REVEAL_SLIT_BEAT_POSTER_WIDTH_MAX)) : REVEAL_SLIT_LANE_POSTER_WIDTH;
}

/** True while another poster may be asked for: under the count, and under the bytes already fetched. */
export function mayAskForMore(asked: number, bytes: number): boolean {
  return asked < REVEAL_POSTERS_MAX && bytes < REVEAL_SLIT_POSTER_BYTES_MAX;
}

/**
 * How wide the one picture of all lanes is, for a graphics card whose widest picture is `maxTextureSize`.
 * Null when that is too narrow for the lanes to be told apart, and the contact sheet should play.
 */
export function atlasWidth(maxTextureSize: number): number | null {
  const width = Math.min(REVEAL_SLIT_ATLAS_WIDTH, Math.floor(maxTextureSize));
  return width >= ATLAS_NARROWEST ? width : null;
}

export type Lane = { x: number; w: number };

/**
 * Where each film's lane is in the picture of all lanes: side by side in the strip's own order and proportions,
 * with the strip's dark gaps between decades. `lines` are shares of the strip's width.
 */
export function lanesOf(lines: { u: number; w: number }[], width: number): Lane[] {
  return lines.map((line) => ({ x: line.u * width, w: Math.max(line.w * width, 0) }));
}

/** How wide the lane of a film rated four is, given any one film's lane: the lane that shows a poster whole. */
export function wholeLane(lane: number, rating: number | null): number {
  return (lane / weightOf(rating)) * weightOf(WHOLE_AT);
}

/** Part of a poster, as shares of its width and height. */
export type Crop = { x: number; y: number; w: number; h: number };

/**
 * The part of its poster a lane shows. Width follows the rating, so a lane is seldom a poster's shape: a narrower
 * one shows the middle of the poster from top to bottom, a wider one the whole width with the top and bottom
 * trimmed. `share` is the lane's width over the width that shows a poster whole. Nothing is ever squashed.
 */
export function cropOf(share: number): Crop {
  const k = Math.min(Math.max(share, 0.05), 4);
  return k <= 1 ? { x: (1 - k) / 2, y: 0, w: k, h: 1 } : { x: 0, y: (1 - 1 / k) / 2, w: 1, h: 1 / k };
}

/** How bright a lane is for its rating, from 0 to 1: the higher rated burn brighter. */
export function gainOf(rating: number | null): number {
  return rating === null ? 0.3 : 0.24 + 0.76 * Math.pow(rating / RATING_MAX, 1.7);
}

/**
 * For every film, the nearest film that has a poster, or null when none has. A lane with no poster of its own is
 * made from that neighbour's light and dark, very soft, in the film's own colour, so it streaks like the lanes
 * beside it and is never a flat bar among them. A film with a poster is its own nearest.
 */
export function nearestWithPoster(has: boolean[]): (number | null)[] {
  const nearest: (number | null)[] = new Array(has.length).fill(null);
  let last: number | null = null;
  for (let film = 0; film < has.length; film++) {
    if (has[film]) last = film;
    nearest[film] = last;
  }
  last = null;
  for (let film = has.length - 1; film >= 0; film--) {
    if (has[film]) last = film;
    const before = nearest[film];
    if (last !== null && (before === null || last - film < film - before)) nearest[film] = last;
  }
  return nearest;
}

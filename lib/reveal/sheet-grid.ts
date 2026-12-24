import { RATING_MAX, REVEAL_POSTER_MIN_CELL_PX } from "@/lib/config";

// The contact sheet (#287): every film a person has logged is on one sheet at once, a frame each. This cuts the
// sheet to the log: ten films are a short strip of large prints, three thousand are a roll of tiny frames.
// Plain functions of how many films there are and how big the screen is.

/** A film's frame is two wide and three tall, as a poster is. */
const FRAME_RATIO = 1.5;
/** Up to this many films, the sheet is a few large prints with their names under them. */
const FEW_FILMS = 24;
/** Past this many films, the sheet is drawn once and brought up in layers: thousands of frames a frame would not hold sixty a second. */
const MANY_FILMS = 400;

export type SheetScreen = { width: number; height: number; phone: boolean; scale?: number };

export type SheetGrid = {
  cols: number;
  rows: number;
  /** One frame, the gap between two, and the room under a frame for its name when the sheet is a few large prints. */
  cell: { w: number; h: number };
  gap: number;
  caption: number;
  /** A few large prints, each with its name. */
  few: boolean;
  /** So many frames that the sheet is drawn once and brought up in layers. */
  many: boolean;
  /** Frames wide enough to show a real poster. Narrower ones are colour tiles from the stored poster colour. */
  posters: boolean;
  /** Each decade starts with a frame that carries its name. A sheet of a few prints has none. */
  decadeFrames: boolean;
  /** Wide enough for the decade's name to be set in its frame. Narrower, the frame is a bare tick. */
  decadeNames: boolean;
  /** Where the whole sheet sits on the screen. */
  box: { x: number; y: number; w: number; h: number };
};

/** The room the sheet may take on a screen: the middle, clear of the words under it and of Skip. */
export function sheetRoom(screen: SheetScreen): { x: number; y: number; w: number; h: number } {
  const { width, height, phone, scale = 1 } = screen;
  const w = phone ? width - 24 : Math.min(width * 0.9, 1700 * scale);
  const y = phone ? Math.max(56, height * 0.075) : height * 0.08;
  const h = height - y - (phone ? 128 : height * 0.2);
  return { x: (width - w) / 2, y, w, h };
}

/**
 * The grid for `films` films in `decades` decades. Every film always has a frame: the frames get smaller as the
 * log gets longer, never fewer. The widest frame that fits wins.
 */
export function sheetGrid(films: number, decades: number, screen: SheetScreen): SheetGrid {
  const room = sheetRoom(screen);
  const few = films <= FEW_FILMS;
  const cells = films + (few ? 0 : decades);
  const gapOf = (w: number) => (few ? (screen.phone ? 10 : 16) : Math.min(12, Math.max(1, w * 0.13)));
  const captionOf = (w: number) => (few ? Math.max(34, w * 0.3) : 0);
  const widest = few ? 230 : 400;

  let best: { cols: number; rows: number; w: number; score: number } | null = null;
  for (let cols = few ? 2 : 4; cols <= 160; cols++) {
    const rows = Math.ceil(cells / cols);
    let w = room.w / cols;
    // The gap and the caption go by the frame's width, so the width is settled in a few rounds.
    for (let round = 0; round < 6; round++) {
      const gap = gapOf(w);
      w = Math.min((room.w - gap * (cols - 1)) / cols, ((room.h - gap * (rows - 1)) / rows - captionOf(w)) / FRAME_RATIO, widest);
    }
    if (w < 2.5) continue;
    // A short last row costs a little, on a sheet of a few prints.
    const score = w - (few && cells % cols ? w * 0.08 : 0);
    if (!best || score > best.score) best = { cols, rows, w, score };
  }
  // A screen too small for any grid still gets one: the smallest frames there are.
  const { cols, rows, w } = best ?? { cols: 160, rows: Math.ceil(cells / 160), w: 2.5 };
  const gap = gapOf(w);
  const caption = captionOf(w);
  const cell = { w, h: w * FRAME_RATIO };
  const boxW = cols * w + (cols - 1) * gap;
  const boxH = rows * (cell.h + caption) + (rows - 1) * gap;
  const posters = w >= REVEAL_POSTER_MIN_CELL_PX;
  return {
    cols,
    rows,
    cell,
    gap,
    caption,
    few,
    many: films > MANY_FILMS,
    posters,
    decadeFrames: !few,
    decadeNames: !few && posters,
    box: { x: (screen.width - boxW) / 2, y: room.y + (room.h - boxH) / 2, w: boxW, h: boxH },
  };
}

/** Where the cell with this place in reading order sits, and how late it is in the sheet's sweep from the top left, from 0 to about 0.85. */
export function sheetCell(grid: SheetGrid, place: number): { x: number; y: number; lag: number } {
  const col = place % grid.cols;
  const row = Math.floor(place / grid.cols);
  return {
    x: grid.box.x + col * (grid.cell.w + grid.gap),
    y: grid.box.y + row * (grid.cell.h + grid.caption + grid.gap),
    lag: (col / grid.cols + (row / grid.rows) * 1.2) * 0.5,
  };
}

/** The sheet develops a rating at a time, from the top down. This is which turn a rating comes up in: 0 for five stars, 5 for the last. */
export function tierOf(rating: number | null): number {
  if (rating === null || rating < 3) return 5;
  return Math.round((RATING_MAX - rating) * 2);
}

/** What each turn is called as it comes up. The last one takes in films with no rating when the log has any. */
export function tierNames(anyUnrated: boolean): string[] {
  return ["5 stars", "4½ stars", "4 stars", "3½ stars", "3 stars", anyUnrated ? "Under 3, or not rated" : "Under 3 stars"];
}

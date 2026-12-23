import {
  APP_ADDRESS,
  APP_NAME,
  HISTORY_PICTURE_BAR_HEIGHT,
  HISTORY_PICTURE_DECADES_MAX,
  HISTORY_PICTURE_HEIGHT,
  HISTORY_PICTURE_MARGIN,
  HISTORY_PICTURE_ROW_MAX_HEIGHT,
  HISTORY_PICTURE_TYPE,
  HISTORY_PICTURE_WIDTH,
} from "@/lib/config";
import { formatCount, formatScore } from "@/lib/format";
import type { DecadeCount, ImportStats } from "@/lib/import/stats";

// The picture of a person's history figures, worked out as a list of parts to draw.
// Nothing here touches a canvas, so it can be tested. components/history-picture.tsx does the drawing.

/** A color token from app/globals.css, without its dashes: "soft" is --soft. */
export type PictureColor = "bg" | "raised" | "line" | "ink" | "soft" | "accent";

/** One line of text. `y` is the line the letters sit on. Text wider than `maxWidth` is drawn smaller until it fits. */
export type PictureText = {
  kind: "text";
  text: string;
  x: number;
  y: number;
  size: number;
  weight: 400 | 600 | 700;
  color: PictureColor;
  /** "right" means `x` is where the text ends. */
  align: "left" | "right";
  maxWidth: number;
};

/** A filled box with rounded corners. `x` and `y` are its top left corner. */
export type PictureBox = { kind: "box"; x: number; y: number; width: number; height: number; radius: number; color: PictureColor };

/** A star, `size` wide and tall. `x` and `y` are its top left corner. */
export type PictureStar = { kind: "star"; x: number; y: number; size: number; color: PictureColor };

export type PicturePart = PictureText | PictureBox | PictureStar;

export type HistoryPicture = { width: number; height: number; parts: PicturePart[] };

type HistoryPictureInput = {
  stats: ImportStats;
  /** How many films the export has saved for later. */
  wanted?: number;
  /** How many lists the export has. */
  lists?: number;
};

const TYPE = HISTORY_PICTURE_TYPE;
const LEFT = HISTORY_PICTURE_MARGIN;
const RIGHT = HISTORY_PICTURE_WIDTH - HISTORY_PICTURE_MARGIN;
const INNER = RIGHT - LEFT;

/** Lays out the picture: a heading, the film count, the other figures, the decade chart, and the site's name. */
export function historyPicture({ stats, wanted = 0, lists = 0 }: HistoryPictureInput): HistoryPicture {
  const parts: PicturePart[] = [];
  const text = (line: Omit<PictureText, "kind" | "align" | "maxWidth"> & Partial<Pick<PictureText, "align" | "maxWidth">>) =>
    parts.push({ kind: "text", align: "left", maxWidth: INNER, ...line });

  // The heading, with the years watched across from it.
  let y = HISTORY_PICTURE_MARGIN + TYPE.heading;
  text({ text: "My film history", x: LEFT, y, size: TYPE.heading, weight: 600, color: "ink", maxWidth: INNER / 2 });
  if (stats.watchedYears) {
    text({ text: yearsLine(stats.watchedYears), x: RIGHT, y, size: TYPE.text, weight: 400, color: "soft", align: "right", maxWidth: INNER / 2 });
  }

  // The film count, the one big number.
  y += 72 + TYPE.count * 0.74;
  text({ text: formatCount(stats.films), x: LEFT - 6, y, size: TYPE.count, weight: 700, color: "ink" });
  y += 56;
  text({ text: stats.films === 1 ? "film" : "films", x: LEFT, y, size: TYPE.text, weight: 400, color: "soft" });

  // Three figures side by side. The average rating has a star, the picture's one use of the accent color.
  y += 64 + TYPE.figure;
  const column = INNER / 3;
  const columnWidth = column - 32;
  const starSize = TYPE.figure * 0.62;
  const figures = [
    { label: "Ratings", value: formatCount(stats.ratings), star: false },
    { label: "Reviews", value: formatCount(stats.reviews), star: false },
    {
      label: "Average rating",
      value: stats.averageRating === null ? "None yet" : formatScore(stats.averageRating),
      star: stats.averageRating !== null,
    },
  ];
  figures.forEach((figure, index) => {
    const x = LEFT + column * index;
    const indent = figure.star ? starSize + 14 : 0;
    if (figure.star) parts.push({ kind: "star", x, y: y - starSize * 1.07, size: starSize, color: "accent" });
    text({ text: figure.value, x: x + indent, y, size: TYPE.figure, weight: 700, color: "ink", maxWidth: columnWidth - indent });
    text({ text: figure.label, x, y: y + 44, size: TYPE.text, weight: 400, color: "soft", maxWidth: columnWidth });
  });
  y += 44;

  const more = moreLine(wanted, lists);
  if (more) {
    y += 60;
    text({ text: more, x: LEFT, y, size: TYPE.text, weight: 400, color: "soft" });
  }

  // The site's name and address sit on the bottom margin. The chart gets the room between.
  const bottom = HISTORY_PICTURE_HEIGHT - HISTORY_PICTURE_MARGIN;
  text({ text: APP_NAME, x: LEFT, y: bottom, size: TYPE.heading, weight: 600, color: "ink", maxWidth: INNER / 2 });
  text({ text: APP_ADDRESS, x: RIGHT, y: bottom, size: TYPE.text, weight: 400, color: "soft", align: "right", maxWidth: INNER / 2 });

  const rows = pictureDecades(stats.decades);
  if (rows.length > 0) {
    y += 64;
    parts.push({ kind: "box", x: LEFT, y, width: INNER, height: 2, radius: 0, color: "line" });
    y += 52;
    text({ text: "Films by release decade", x: LEFT, y, size: TYPE.text, weight: 400, color: "soft" });
    y += 28;

    const room = bottom - TYPE.heading - 56 - y;
    const rowHeight = Math.min(HISTORY_PICTURE_ROW_MAX_HEIGHT, Math.floor(room / rows.length));
    const busiest = Math.max(...rows.map((row) => row.count), 1);
    const labelWidth = 176;
    const countWidth = 112;
    const barLeft = LEFT + labelWidth;
    const barWidth = INNER - labelWidth - countWidth;
    const radius = 3;

    rows.forEach((row, index) => {
      const top = y + rowHeight * index;
      const baseline = top + rowHeight / 2 + TYPE.text * 0.35;
      const barTop = top + (rowHeight - HISTORY_PICTURE_BAR_HEIGHT) / 2;
      text({ text: row.label, x: LEFT, y: baseline, size: TYPE.text, weight: 400, color: "soft", maxWidth: labelWidth - 16 });
      // Plain gray bars, as on the screen.
      parts.push({ kind: "box", x: barLeft, y: barTop, width: barWidth, height: HISTORY_PICTURE_BAR_HEIGHT, radius, color: "raised" });
      if (row.count > 0) {
        const filled = Math.max(4, Math.round((row.count / busiest) * barWidth));
        parts.push({ kind: "box", x: barLeft, y: barTop, width: filled, height: HISTORY_PICTURE_BAR_HEIGHT, radius, color: "soft" });
      }
      text({ text: formatCount(row.count), x: RIGHT, y: baseline, size: TYPE.text, weight: 400, color: "ink", align: "right", maxWidth: countWidth - 16 });
    });
  }

  return { width: HISTORY_PICTURE_WIDTH, height: HISTORY_PICTURE_HEIGHT, parts };
}

/** One row of the picture's decade chart. */
export type PictureDecade = { label: string; count: number };

/**
 * The rows of the decade chart, oldest first. The picture has room for HISTORY_PICTURE_DECADES_MAX rows,
 * so with more decades than that the oldest are added up into one "Before" row.
 */
export function pictureDecades(decades: DecadeCount[]): PictureDecade[] {
  const named = (shown: DecadeCount[]) => shown.map(({ decade, count }) => ({ label: `${decade}s`, count }));
  if (decades.length <= HISTORY_PICTURE_DECADES_MAX) return named(decades);

  const kept = decades.slice(-(HISTORY_PICTURE_DECADES_MAX - 1));
  const older = decades.slice(0, -(HISTORY_PICTURE_DECADES_MAX - 1));
  const olderCount = older.reduce((sum, { count }) => sum + count, 0);
  return [{ label: `Before ${kept[0].decade}`, count: olderCount }, ...named(kept)];
}

function yearsLine(years: { first: number; last: number }): string {
  return years.first === years.last ? `Watched in ${years.first}` : `Watched from ${years.first} to ${years.last}`;
}

/** The films saved for later and the lists, in one line. Empty when the export has neither. */
function moreLine(wanted: number, lists: number): string {
  const pieces = [];
  if (wanted > 0) pieces.push(`${formatCount(wanted)} in Want to watch`);
  if (lists > 0) pieces.push(lists === 1 ? "1 list" : `${formatCount(lists)} lists`);
  return pieces.join("  ·  ");
}

import { APP_NAME, CARD_PICTURE_HEIGHT, CARD_PICTURE_WIDTH, RATING_MAX } from "@/lib/config";
import type { Card } from "./card";
import { fromHex } from "./colour";
import { glowLines } from "./glow";
import { BRIGHT_CLEAR, lightOf, ZONE_HEIGHT, type Layout } from "./layout";

// Draws the strip of the "You on film" card on a canvas, and the picture a person can save.
// Both come from the one layout (lib/card/layout.ts), so the card and the picture cannot disagree.

/** The canvas the strip is drawn on, in its own pixels, and how many of them make one hundredth of the card's width. */
export const PRINT_WIDTH = 1800;
export const PRINT_HEIGHT = 1361;
const UNIT = 18;

/** How faint the films behind the bright lines of a large log are. */
const GROUND_LIGHT = 0.5;

/** The card's own colours, read from the tokens in app/globals.css (--print-field and the rest). */
export type Palette = {
  field: string;
  black: string;
  light: string;
  burn: string;
  paper: string;
  paperInk: string;
  paperSoft: string;
  room: string;
};

/** The names of the card's colour tokens, without their "--print-" start, by the place each has in the palette. */
const TOKENS: Record<keyof Palette, string> = {
  field: "field",
  black: "black",
  light: "light",
  burn: "burn",
  paper: "paper",
  paperInk: "paper-ink",
  paperSoft: "paper-soft",
  room: "room",
};

/**
 * The card's colours as `token` gives them, or null when any one is not a colour like "#0b0a09". A page whose
 * styles have not arrived gives nothing for a token, and a drawing made from nothing fails.
 */
export function paletteFrom(token: (name: string) => string): Palette | null {
  const palette = {} as Palette;
  for (const [place, name] of Object.entries(TOKENS) as [keyof Palette, string][]) {
    const colour = token(name).trim();
    if (!/^#[0-9a-f]{6}$/i.test(colour)) return null;
    palette[place] = colour;
  }
  return palette;
}

/** The same colour, partly see-through. */
function faded(hex: string, alpha: number): string {
  return `rgba(${fromHex(hex).join(", ")}, ${alpha})`;
}

/** The strip at rest: one line a film, in its own colour, as bright as its rating. Nothing glows. */
export function drawPrint(ctx: CanvasRenderingContext2D, card: Card, layout: Layout, palette: Palette): void {
  const { frame } = layout;
  const win = { x: frame.x * UNIT, y: frame.y * UNIT, w: frame.w * UNIT, h: frame.h * UNIT };
  const top = win.y + win.h * LINE_INSET;
  const height = win.h * (1 - 2 * LINE_INSET);
  // A five burns: a paler core down the middle of its line.
  const burn = (x: number, w: number) => {
    ctx.fillStyle = palette.burn;
    ctx.globalAlpha = 0.3;
    ctx.fillRect(x + w * 0.22, top, w * 0.56, height);
  };

  ctx.save();
  ctx.clearRect(0, 0, PRINT_WIDTH, PRINT_HEIGHT);
  ctx.fillStyle = palette.field;
  ctx.fillRect(0, 0, PRINT_WIDTH, PRINT_HEIGHT);
  ctx.fillStyle = palette.black;
  ctx.fillRect(win.x, win.y, win.w, win.h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(win.x, win.y, win.w, win.h);
  ctx.clip();
  card.films.forEach((film, index) => {
    const x = layout.boxes[index].x * UNIT;
    const w = drawnWidth(layout.boxes[index].w * UNIT);
    ctx.fillStyle = film.colour;
    ctx.globalAlpha = groundLight(film.rating, layout.large);
    ctx.fillRect(x, top, w, height);
    if (!layout.large && film.rating === RATING_MAX) burn(x, w);
  });
  // The bright lines, each in a slot of black cut out of the ground.
  for (const bright of layout.bright) {
    const film = card.films[bright.film];
    const x = (bright.centre - bright.width / 2) * UNIT;
    const w = bright.width * UNIT;
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.black;
    ctx.fillRect(x - BRIGHT_CLEAR * UNIT, win.y, w + 2 * BRIGHT_CLEAR * UNIT, win.h);
    ctx.fillStyle = film.colour;
    ctx.globalAlpha = brightLight(film.rating);
    ctx.fillRect(x, top, w, height);
    if (film.rating === RATING_MAX) burn(x, w);
  }
  ctx.globalAlpha = 1;
  // The lamp behind the strip: brightest across the middle, falling away to the top and bottom edges.
  const lamp = ctx.createLinearGradient(0, win.y, 0, win.y + win.h);
  lamp.addColorStop(0, faded(palette.black, 0.62));
  lamp.addColorStop(0.34, faded(palette.black, 0));
  lamp.addColorStop(0.66, faded(palette.black, 0));
  lamp.addColorStop(1, faded(palette.black, 0.62));
  ctx.fillStyle = lamp;
  ctx.fillRect(win.x, win.y, win.w, win.h);
  ctx.restore();

  ctx.strokeStyle = faded(palette.light, 0.4);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(win.x, win.y, win.w, win.h);
  ctx.restore();
}

/** A line stops this share of the strip's height short of its top and bottom edges. */
export const LINE_INSET = 0.03;

/** How wide a line is drawn in a space `full` wide, in the canvas's pixels: a hair of black is left between two lines wide enough to spare it. */
export function drawnWidth(full: number): number {
  return full > 5 ? full - Math.min(2.5, full * 0.16) : full + 0.4;
}

/** How strongly a film's line is lit on the strip: by its rating, and fainter when it is part of a large log's ground. */
export function groundLight(rating: number | null, large: boolean): number {
  return lightOf(rating) * (large ? GROUND_LIGHT : 1);
}

/** How strongly a bright line standing over a large log's ground is lit. */
export function brightLight(rating: number | null): number {
  return Math.max(lightOf(rating), 0.4);
}

/**
 * The canvas halation is drawn on is this many times smaller than the strip's, each way. Light is soft, so nothing
 * the eye could see is lost, and a blur costs by its area.
 */
export const HALO_SCALE = 4;
export const HALO_WIDTH = PRINT_WIDTH / HALO_SCALE;
export const HALO_HEIGHT = Math.ceil(PRINT_HEIGHT / HALO_SCALE);

/**
 * The light every glowing line throws, each in its own colour, on a canvas of its own. The card lays it over the
 * strip only where the person's light is (app/globals.css, .yof-halo). The saved picture has no light, so there
 * it is the five-star lines alone. The canvas may be any size: everything is measured from its width.
 */
export function drawHalation(ctx: CanvasRenderingContext2D, card: Card, layout: Layout, where: "light" | "picture"): void {
  const unit = ctx.canvas.width / 100;
  const top = (layout.frame.y + layout.frame.h * LINE_INSET) * unit;
  const height = layout.frame.h * (1 - 2 * LINE_INSET) * unit;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // Light adds to light.
  ctx.globalCompositeOperation = "lighter";
  for (const line of glowLines(card, layout, where)) {
    const x = line.x * unit;
    const w = Math.max(line.w * unit, 0.6);
    ctx.shadowColor = line.colour;
    ctx.fillStyle = line.colour;
    ctx.shadowBlur = height * line.glow.blur;
    ctx.globalAlpha = line.glow.alpha;
    ctx.fillRect(x, top, w, height);
    if (!line.glow.core) continue;
    ctx.shadowColor = line.core;
    ctx.fillStyle = line.core;
    ctx.shadowBlur = height * line.glow.core.blur;
    ctx.globalAlpha = line.glow.core.alpha;
    ctx.fillRect(x + w * 0.2, top, w * 0.6, height);
  }
  ctx.restore();
}

/** The two faces the card is set in, as the browser knows them: what `font-family` computes to. */
export type Faces = { sans: string; serif: string };

/**
 * The picture a person can save: the whole front of the card on one canvas, with no light on it: its five-star
 * lines glow, each in its own colour, and every other line is as it is at rest. `card` and `layout` must be the picture's own: the ones made without private logs.
 */
export function drawPicture(ctx: CanvasRenderingContext2D, card: Card, layout: Layout, leadLines: string[], palette: Palette, faces: Faces): void {
  const W = CARD_PICTURE_WIDTH;
  const H = CARD_PICTURE_HEIGHT;
  const cardH = H - 160;
  const cardW = (cardH * 5) / 7;
  const x0 = (W - cardW) / 2;
  const y0 = (H - cardH) / 2;
  const u = cardW / 100;
  const sans = (weight: number, size: number) => `${weight} ${size * u}px ${faces.sans}`;
  const rule = faded(palette.paperInk, 0.28);

  ctx.save();
  ctx.fillStyle = palette.room;
  ctx.fillRect(0, 0, W, H);
  ctx.shadowColor = faded(palette.black, 0.7);
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 30;
  ctx.fillStyle = palette.paper;
  ctx.fillRect(x0, y0, cardW, cardH);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // The name band.
  const bandH = 18.2 * u;
  const zoneY = y0 + bandH;
  const zoneH = ZONE_HEIGHT * u;
  const labelY = zoneY + zoneH;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = palette.paperInk;
  ctx.font = sans(700, 7.6);
  ctx.letterSpacing = `${-0.025 * 7.6 * u}px`;
  ctx.fillText(card.name, x0 + 5 * u, y0 + 9.75 * u);
  ctx.letterSpacing = "0px";
  ctx.fillStyle = palette.paperSoft;
  ctx.font = sans(400, 3.1);
  ctx.fillText(card.made, x0 + 5 * u, y0 + 14.55 * u);
  card.swatches.forEach((colour, index) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x0 + (95 - 2.6 - (card.swatches.length - 1 - index) * 3.6) * u, y0 + bandH / 2 - 1.3 * u, 2.6 * u, 2.6 * u);
  });

  // The strip, then the glow of its five-star lines over all of it. A picture has no light to move.
  const print = document.createElement("canvas");
  print.width = PRINT_WIDTH;
  print.height = PRINT_HEIGHT;
  const printCtx = print.getContext("2d");
  const glow = document.createElement("canvas");
  glow.width = HALO_WIDTH;
  glow.height = HALO_HEIGHT;
  const glowCtx = glow.getContext("2d");
  if (!printCtx || !glowCtx) throw new Error("This browser can’t draw the picture.");
  drawPrint(printCtx, card, layout, palette);
  ctx.drawImage(print, x0, zoneY, cardW, zoneH);
  drawHalation(glowCtx, card, layout, "picture");
  ctx.globalCompositeOperation = "screen";
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(glow, x0, zoneY, cardW, zoneH);
  ctx.globalCompositeOperation = "source-over";

  // The lines and words over the strip, from the same list as the card on the page.
  ctx.fillStyle = faded(palette.light, 0.55);
  for (const line of layout.rules) ctx.fillRect(x0 + line.x * u, zoneY + line.top * u, 1, line.h * u);
  ctx.font = sans(500, 3.1);
  ctx.textBaseline = "top";
  for (const label of layout.labels) {
    ctx.fillStyle = faded(palette.light, label.dim ? 0.62 : 0.9);
    ctx.textAlign = label.anchor;
    ctx.fillText(label.text, x0 + label.x * u, zoneY + (label.top + 0.25) * u);
  }

  // The label: the leading sentence, the other findings as ruled rows, the small fields.
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = palette.paperInk;
  ctx.font = `400 ${5.6 * u}px ${faces.serif}`;
  let y = labelY + 2.6 * u;
  for (const text of leadLines) {
    ctx.fillText(text, x0 + 5 * u, y + 4.75 * u);
    y += 5.6 * 1.12 * u;
  }
  y += 1.8 * u;
  ctx.font = sans(400, 3.3);
  for (const text of card.front.slice(1)) {
    ctx.fillStyle = rule;
    ctx.fillRect(x0 + 5 * u, y, 90 * u, 1);
    ctx.fillStyle = palette.paperInk;
    ctx.fillText(text, x0 + 5 * u, y + 4.1 * u, 90 * u);
    y += (1.7 + 3.3 * 1.3) * u;
  }
  let fx = x0 + 5 * u;
  const fy = y0 + cardH - 4.05 * u;
  for (const field of card.fields) {
    ctx.fillStyle = palette.paperSoft;
    ctx.font = sans(400, 3.1);
    ctx.fillText(field.name, fx, fy);
    fx += ctx.measureText(field.name).width + 1.2 * u;
    ctx.fillStyle = palette.paperInk;
    ctx.font = sans(600, 3.1);
    ctx.fillText(field.value, fx, fy);
    fx += ctx.measureText(field.value).width + 4 * u;
  }
  ctx.fillStyle = rule;
  ctx.fillRect(x0, zoneY - 1, cardW, 1);

  // The light on the paper, fixed.
  const lx = x0 + cardW * 0.3;
  const ly = y0 + cardH * 0.22;
  const glare = ctx.createRadialGradient(lx, ly, 0, lx, ly, cardH * 0.75);
  glare.addColorStop(0, faded(palette.burn, 0.14));
  glare.addColorStop(0.45, faded(palette.burn, 0));
  glare.addColorStop(0.45, faded(palette.black, 0));
  glare.addColorStop(1, faded(palette.black, 0.2));
  ctx.fillStyle = glare;
  ctx.fillRect(x0, y0, cardW, cardH);

  ctx.fillStyle = faded(palette.light, 0.5);
  ctx.font = `500 24px ${faces.sans}`;
  ctx.textAlign = "center";
  ctx.fillText(APP_NAME, W / 2, H - 30);
  ctx.restore();
}

import { APP_NAME, CARD_PICTURE_HEIGHT, CARD_PICTURE_WIDTH, RATING_MAX } from "@/lib/config";
import type { Card } from "./card";
import { fromHex } from "./colour";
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
  glow: string;
  glowCore: string;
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
  glow: "glow",
  glowCore: "glow-core",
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

/**
 * The strip: one line a film. `reveal` is how far across each pass has gone down, from 0 to 1:
 * silver and grey first, then the warm colours, the greens and the cool ones. All 1 is the finished print.
 */
export function drawPrint(ctx: CanvasRenderingContext2D, card: Card, layout: Layout, palette: Palette, reveal = [1, 1, 1, 1]): void {
  const { frame } = layout;
  const win = { x: frame.x * UNIT, y: frame.y * UNIT, w: frame.w * UNIT, h: frame.h * UNIT };
  const top = win.y + win.h * 0.03;
  const height = win.h * 0.94;
  const edgeOf = (pass: number) => win.x + reveal[pass] * win.w;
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
  for (let pass = 0; pass < 4; pass++) {
    if (reveal[pass] <= 0) continue;
    card.films.forEach((film, index) => {
      if (film.pass !== pass) return;
      const x = layout.boxes[index].x * UNIT;
      const full = layout.boxes[index].w * UNIT;
      if (x > edgeOf(pass)) return;
      const w = full > 5 ? full - Math.min(2.5, full * 0.16) : full + 0.4;
      ctx.fillStyle = film.colour;
      ctx.globalAlpha = lightOf(film.rating) * (layout.large ? GROUND_LIGHT : 1);
      ctx.fillRect(x, top, w, height);
      if (!layout.large && film.rating === RATING_MAX) burn(x, w);
    });
    ctx.globalAlpha = 1;
    if (reveal[pass] < 1) {
      ctx.fillStyle = palette.light;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(edgeOf(pass) - 3, win.y, 3, win.h);
      ctx.globalAlpha = 1;
    }
  }
  // The bright lines, each in a slot of black cut out of the ground.
  for (const bright of layout.bright) {
    const film = card.films[bright.film];
    const x = (bright.centre - bright.width / 2) * UNIT;
    const w = bright.width * UNIT;
    if (x > edgeOf(film.pass) || reveal[film.pass] <= 0) continue;
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.black;
    ctx.fillRect(x - BRIGHT_CLEAR * UNIT, win.y, w + 2 * BRIGHT_CLEAR * UNIT, win.h);
    ctx.fillStyle = film.colour;
    ctx.globalAlpha = Math.max(lightOf(film.rating), 0.4);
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

/** Only the five-star lines a reader can see, as the red-orange light they throw onto the black beside them. */
export function drawHalation(ctx: CanvasRenderingContext2D, card: Card, layout: Layout, palette: Palette): void {
  const { frame } = layout;
  const fives = layout.large
    ? layout.bright.filter((one) => card.films[one.film].rating === RATING_MAX).map((one) => ({ x: one.centre - one.width / 2, w: one.width }))
    : layout.boxes.filter((_, index) => card.films[index].rating === RATING_MAX);
  ctx.save();
  ctx.clearRect(0, 0, PRINT_WIDTH, PRINT_HEIGHT);
  // Many fives side by side would add up to a flood, so each one glows less the more there are.
  const each = Math.min(1, Math.max(0.28, Math.pow(5 / Math.max(fives.length, 1), 0.3)));
  const layers: [blur: number, glow: string, alpha: number][] = [
    [90, palette.glow, 0.5],
    [30, palette.glowCore, 0.5],
  ];
  for (const [blur, glow, alpha] of layers) {
    ctx.shadowColor = faded(glow, 0.95);
    ctx.shadowBlur = blur;
    ctx.fillStyle = faded(palette.glow, alpha * each);
    ctx.globalAlpha = Math.max(each, 0.5);
    for (const five of fives) ctx.fillRect(five.x * UNIT - 1, (frame.y + frame.h * 0.03) * UNIT, Math.max(five.w * UNIT, 3) + 2, frame.h * 0.94 * UNIT);
  }
  ctx.restore();
}

/** The two faces the card is set in, as the browser knows them: what `font-family` computes to. */
export type Faces = { sans: string; serif: string };

/**
 * The picture a person can save: the whole front of the card on one canvas, with the light fixed and the glow
 * baked in. `card` and `layout` must be the picture's own: the ones made without private logs.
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

  // The strip, then the glow of its five-star lines, strongest toward the upper left where the light sits.
  const print = document.createElement("canvas");
  print.width = PRINT_WIDTH;
  print.height = PRINT_HEIGHT;
  const printCtx = print.getContext("2d");
  const glow = document.createElement("canvas");
  glow.width = PRINT_WIDTH;
  glow.height = PRINT_HEIGHT;
  const glowCtx = glow.getContext("2d");
  if (!printCtx || !glowCtx) throw new Error("This browser can’t draw the picture.");
  drawPrint(printCtx, card, layout, palette);
  ctx.drawImage(print, x0, zoneY, cardW, zoneH);
  drawHalation(glowCtx, card, layout, palette);
  glowCtx.globalCompositeOperation = "destination-in";
  const mask = glowCtx.createRadialGradient(PRINT_WIDTH * 0.36, PRINT_HEIGHT * 0.4, 0, PRINT_WIDTH * 0.36, PRINT_HEIGHT * 0.4, PRINT_WIDTH * 0.95);
  mask.addColorStop(0, "rgba(0, 0, 0, 1)");
  mask.addColorStop(0.35, "rgba(0, 0, 0, 0.75)");
  mask.addColorStop(1, "rgba(0, 0, 0, 0.22)");
  glowCtx.fillStyle = mask;
  glowCtx.fillRect(0, 0, PRINT_WIDTH, PRINT_HEIGHT);
  ctx.globalCompositeOperation = "screen";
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

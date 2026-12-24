import type { Card } from "@/lib/card/card";
import { fromHex } from "@/lib/card/colour";
import { brightLight, drawnWidth, groundLight, LINE_INSET, PRINT_WIDTH, type Faces, type Palette } from "@/lib/card/draw";
import type { Layout } from "@/lib/card/layout";
import { decadeOf } from "@/lib/card/words";
import { REVEAL_POSTERS_AT_ONCE } from "@/lib/config";

// What both reveals draw with (#287): the screen, the card they end on, a few easings, words, posters, and the
// print itself. Everything is measured in the screen's own pixels, as getBoundingClientRect gives them, so the
// page's enlarging on a big screen and the browser's zoom are already counted.

export type Rect = { x: number; y: number; w: number; h: number };

export type Scene = {
  /** The screen the reveal fills, and how many canvas pixels make one of its pixels. */
  W: number;
  H: number;
  dpr: number;
  phone: boolean;
  /** How much the page is enlarged on a big screen (lib/page-scale.ts). Words in the reveal grow with it. */
  scale: number;
  card: Card;
  layout: Layout;
  palette: Palette;
  faces: Faces;
  /** Where the card's strip is on the screen. Read again every frame, so the reveal lands on it wherever it is. */
  F: Rect;
  /** Each film's line on the strip: where it starts and how wide it is drawn, as shares of the strip's width. */
  lines: { u: number; w: number }[];
  /** Each film's line as it looks at rest on the black of the strip. */
  lineColour: string[];
  decades: { decade: number; name: string; films: number[] }[];
  /** The canvas the card's own strip is drawn on. The reveal ends by laying this very picture down. */
  print: HTMLCanvasElement;
  posters: Posters;
};

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** How far t is from a to b, from 0 to 1. */
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const outCubic = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const smooth = (t: number) => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
export const bump = (t: number) => Math.sin(Math.PI * clamp(t, 0, 1));

/** A colour laid over the strip's black at some strength, as one solid colour. */
export function over(colour: string, alpha: number, ground: string): string {
  const [top, under] = [fromHex(colour), fromHex(ground)];
  return `rgb(${top.map((part, k) => Math.round(part * alpha + under[k] * (1 - alpha))).join(" ")})`;
}

/** The same colour, partly see-through. */
export function faded(hex: string, alpha: number): string {
  return `rgb(${fromHex(hex).join(" ")} / ${alpha})`;
}

/** The decades of a card's films, oldest first, each with its films by their place in card.films. */
export function decadesOf(card: Card): Scene["decades"] {
  const decades: Scene["decades"] = [];
  card.films.forEach((film, index) => {
    const decade = decadeOf(film.year);
    if (decades.length === 0 || decades[decades.length - 1].decade !== decade) decades.push({ decade, name: `${decade}s`, films: [] });
    decades[decades.length - 1].films.push(index);
  });
  return decades;
}

/** The parts of a scene that come from the card and its layout alone. */
export function sceneOf(card: Card, layout: Layout, palette: Palette): Pick<Scene, "lines" | "lineColour" | "decades"> {
  const { frame } = layout;
  // The strip's canvas is PRINT_WIDTH across for 100 hundredths of the card.
  const unit = PRINT_WIDTH / 100;
  const lines = layout.boxes.map((box) => ({ u: (box.x - frame.x) / frame.w, w: drawnWidth(box.w * unit) / unit / frame.w }));
  const lineColour = card.films.map((film) => over(film.colour, groundLight(film.rating, layout.large), palette.black));
  return { lines, lineColour, decades: decadesOf(card) };
}

/** What is needed to know which posters a reveal will want, before there is a card on the screen. */
export type Outline = Pick<Scene, "W" | "H" | "dpr" | "phone" | "scale" | "card" | "decades">;

/** Where a film's line stands when the strip is in `F`. */
export function lineRect(scene: Scene, film: number, F: Rect): Rect {
  const line = scene.lines[film];
  return { x: F.x + line.u * F.w, y: F.y + F.h * LINE_INSET, w: line.w * F.w, h: F.h * (1 - 2 * LINE_INSET) };
}

/** The bright lines of a large log, standing over its ground, when the strip is in `F`. */
export function brightRects(scene: Scene, F: Rect): { film: number; rect: Rect; colour: string }[] {
  const { layout, card, palette } = scene;
  return layout.bright.map((one) => ({
    film: one.film,
    rect: { x: F.x + ((one.centre - one.width / 2 - layout.frame.x) / layout.frame.w) * F.w, y: F.y + F.h * LINE_INSET, w: (one.width / layout.frame.w) * F.w, h: F.h * (1 - 2 * LINE_INSET) },
    colour: over(card.films[one.film].colour, brightLight(card.films[one.film].rating), palette.black),
  }));
}

/**
 * The card's own strip, laid down in `F`: the very picture the card shows under the reveal, so nothing moves or
 * changes when the reveal is taken away. A hair more than the strip is copied, for the thin frame around it.
 */
export function drawPrintAt(ctx: CanvasRenderingContext2D, scene: Scene, F: Rect, alpha = 1): void {
  if (alpha <= 0.003) return;
  const { frame } = scene.layout;
  const unit = scene.print.width / 100;
  const edge = 2;
  const per = F.w / (frame.w * unit);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(scene.print, frame.x * unit - edge, frame.y * unit - edge, frame.w * unit + 2 * edge, frame.h * unit + 2 * edge, F.x - edge * per, F.y - edge * per, F.w + 2 * edge * per, F.h + 2 * edge * per);
  ctx.restore();
}

export type TextStyle = { alpha?: number; fill?: string; weight?: number; serif?: boolean; align?: CanvasTextAlign; base?: CanvasTextBaseline };

/** One line of words. */
export function words(ctx: CanvasRenderingContext2D, scene: Scene, text: string, x: number, y: number, size: number, style: TextStyle = {}): void {
  const alpha = style.alpha ?? 1;
  if (alpha <= 0.004) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = style.fill ?? scene.palette.light;
  ctx.font = fontOf(scene, size, style);
  ctx.textAlign = style.align ?? "left";
  ctx.textBaseline = style.base ?? "alphabetic";
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function fontOf(scene: Scene, size: number, style: TextStyle = {}): string {
  return `${style.weight ?? (style.serif ? 400 : 500)} ${size}px ${style.serif ? scene.faces.serif : scene.faces.sans}`;
}

/** The text cut short with an ellipsis so it is no wider than `most`, in the font the context has. */
export function cutToFit(ctx: CanvasRenderingContext2D, text: string, most: number): string {
  if (ctx.measureText(text).width <= most) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > most) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

// ---- Posters ----

const TMDB_IMAGES = "https://image.tmdb.org/t/p/";
/** The widths TMDB keeps a poster in, smallest first. */
const POSTER_WIDTHS = [92, 154, 185, 342, 500, 780] as const;

/** The smallest of TMDB's poster sizes that is at least `pixels` wide, in canvas pixels. */
export function posterWidth(pixels: number): number {
  return POSTER_WIDTHS.find((width) => width >= pixels) ?? POSTER_WIDTHS[POSTER_WIDTHS.length - 1];
}

/** Pictures already asked for, by address, so a poster fetched while the page was idle is not fetched again. */
const asked = new Map<string, Promise<HTMLImageElement | null>>();

function fetchPoster(address: string): Promise<HTMLImageElement | null> {
  let waiting = asked.get(address);
  if (!waiting) {
    waiting = new Promise((resolve) => {
      const image = new Image();
      // Asked for in a way the graphics card may use it too. TMDB's image server allows it.
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = address;
    });
    asked.set(address, waiting);
  }
  return waiting;
}

/** The posters a reveal has, by the film's place in card.films. A film whose poster has not arrived is drawn as a tile of its colour. */
export class Posters {
  private readonly ready = new Map<number, HTMLImageElement>();

  get(film: number): HTMLImageElement | null {
    return this.ready.get(film) ?? null;
  }

  /**
   * Fetches posters a few at a time, in the order given. The promise is kept when all have arrived or failed.
   * A poster that fails is simply not there.
   */
  fetch(card: Card, wanted: { film: number; width: number }[]): Promise<void> {
    const queue = wanted.filter((one) => card.films[one.film].poster);
    const next = async (): Promise<void> => {
      for (let one = queue.shift(); one !== undefined; one = queue.shift()) {
        const { film, width } = one;
        const image = await fetchPoster(`${TMDB_IMAGES}w${width}${card.films[film].poster}`);
        // A wider picture of the same poster is never replaced by a narrower one.
        if (image && (this.ready.get(film)?.naturalWidth ?? 0) < image.naturalWidth) this.ready.set(film, image);
      }
    };
    return Promise.all(Array.from({ length: REVEAL_POSTERS_AT_ONCE }, next)).then(() => undefined);
  }
}

export type PosterStyle = { alpha?: number; lit?: number; title?: boolean };

/**
 * One film's poster in a frame: the real one when it has arrived, cropped to fill, and otherwise a tile of the
 * film's stored poster colour with a darker foot, and its title when there is room. `lit` dims it, from 0 to 1.
 */
export function drawPoster(ctx: CanvasRenderingContext2D, scene: Scene, film: number, x: number, y: number, w: number, h: number, style: PosterStyle = {}): void {
  const alpha = style.alpha ?? 1;
  if (alpha <= 0.004 || w <= 0 || h <= 0) return;
  const lit = clamp(style.lit ?? 1, 0, 1);
  const { colour, title } = scene.card.films[film];
  const image = scene.posters.get(film);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(5 * scene.scale, w * 0.06));
  ctx.clip();
  if (image) {
    const ratio = image.naturalWidth / image.naturalHeight;
    const [sw, sh] = ratio > w / h ? [image.naturalHeight * (w / h), image.naturalHeight] : [image.naturalWidth, image.naturalWidth / (w / h)];
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
    if (lit < 1) {
      ctx.fillStyle = faded(scene.palette.black, 1 - lit);
      ctx.fillRect(x, y, w, h);
    }
  } else {
    ctx.fillStyle = over(colour, 0.62 * lit, scene.palette.black);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = over(colour, 0.3 * lit, scene.palette.black);
    ctx.fillRect(x, y + h * 0.62, w, h * 0.38);
    if (style.title && w >= 80) {
      const size = w * 0.098;
      ctx.fillStyle = scene.palette.light;
      ctx.font = fontOf(scene, size, { serif: true, weight: 500 });
      ctx.textBaseline = "top";
      const lines: string[] = [];
      let line = "";
      for (const word of title.split(" ")) {
        const longer = line ? `${line} ${word}` : word;
        if (ctx.measureText(longer).width > w * 0.8 && line) {
          lines.push(line);
          line = word;
        } else line = longer;
      }
      lines.push(line);
      lines.slice(0, 3).forEach((text, n) => ctx.fillText(cutToFit(ctx, text, w * 0.8), x + w * 0.1, y + h * 0.665 + n * size * 1.14));
    }
  }
  ctx.restore();
}

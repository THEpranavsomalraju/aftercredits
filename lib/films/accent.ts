import {
  ACCENT_GRAY_BELOW,
  ACCENT_HUE_GROUPS,
  ACCENT_MIN_CONTRAST,
  ACCENT_MIN_SATURATION,
  ACCENT_PAGE_COLOR,
  DEFAULT_ACCENT,
} from "@/lib/config";

/** A color as red, green, and blue, each from 0 to 255. */
export type Rgb = { r: number; g: number; b: number };

/**
 * The strongest color in a poster, or null when the poster is all black, white, and gray.
 *
 * Pixels are grouped by hue (reds together, blues together, and so on).
 * Each pixel counts for as much as it is vivid, so a group wins by being
 * vivid, by covering a lot of the poster, or both. The answer is the winning
 * group's average color.
 */
export function strongestColor(pixels: Rgb[]): Rgb | null {
  const groups = new Map<number, { weight: number; r: number; g: number; b: number }>();

  for (const pixel of pixels) {
    const vivid = vividness(pixel);
    if (vivid < ACCENT_GRAY_BELOW) continue;

    const key = Math.floor((toHsl(pixel).h / 360) * ACCENT_HUE_GROUPS) % ACCENT_HUE_GROUPS;
    const group = groups.get(key) ?? { weight: 0, r: 0, g: 0, b: 0 };
    group.weight += vivid;
    group.r += pixel.r * vivid;
    group.g += pixel.g * vivid;
    group.b += pixel.b * vivid;
    groups.set(key, group);
  }

  const best = [...groups.values()].sort((a, b) => b.weight - a.weight)[0];
  if (!best) return null;
  const average = (sum: number) => Math.round(sum / best.weight);
  return { r: average(best.r), g: average(best.g), b: average(best.b) };
}

/** How far a color is from gray, from 0 (black, white, or gray) to 1 (a pure color). */
function vividness({ r, g, b }: Rgb): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

/**
 * Turns a poster's main color into an accent that reads on the dark page.
 *
 * Posters are often dark or muted. This keeps the hue, makes a muted color
 * more vivid, and brightens it step by step until it has enough contrast
 * against the page. A gray poster has no hue to keep, so it gets the fallback.
 */
export function liftAccent(color: Rgb): string {
  if (vividness(color) < ACCENT_GRAY_BELOW) return DEFAULT_ACCENT;
  const { h, s, l } = toHsl(color);

  const saturation = Math.max(s, ACCENT_MIN_SATURATION);
  const page = fromHex(ACCENT_PAGE_COLOR);

  // White has far more contrast than we ask for, so this always ends.
  let lightness = l;
  let lifted = fromHsl(h, saturation, lightness);
  while (contrast(lifted, page) < ACCENT_MIN_CONTRAST && lightness < 1) {
    lightness = Math.min(1, lightness + 0.02);
    lifted = fromHsl(h, saturation, lightness);
  }
  return toHex(lifted);
}

/** How far apart two colors are in brightness, from 1 (the same) to 21 (black on white). The WCAG formula. */
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export function fromHex(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function toHex({ r, g, b }: Rgb): string {
  return "#" + [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("");
}

function luminance({ r, g, b }: Rgb): number {
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Hue from 0 to 360, saturation and lightness from 0 to 1. */
function toHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const l = (max + min) / 2;
  const spread = max - min;
  if (spread === 0) return { h: 0, s: 0, l };

  const s = spread / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === red) h = ((green - blue) / spread) % 6;
  else if (max === green) h = (blue - red) / spread + 2;
  else h = (red - green) / spread + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const second = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
  const base = l - chroma / 2;
  const sector = Math.floor(h / 60) % 6;
  const [red, green, blue] = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ][sector];
  // Rounded to whole numbers here, so the contrast we check is the contrast of the color we return.
  const whole = (part: number) => Math.round((part + base) * 255);
  return { r: whole(red), g: whole(green), b: whole(blue) };
}
